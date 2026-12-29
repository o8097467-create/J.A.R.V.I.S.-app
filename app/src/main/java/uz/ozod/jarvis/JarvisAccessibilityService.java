package uz.ozod.jarvis;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Path;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Locale;

public class JarvisAccessibilityService extends AccessibilityService {

    private static volatile JarvisAccessibilityService instance;

    public static JarvisAccessibilityService getInstance() {
        return instance;
    }

    public static boolean isConnected() {
        return instance != null;
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // On-demand reads keep CPU/battery usage near zero.
    }

    @Override
    public void onInterrupt() {
        // No-op
    }

    @Override
    public boolean onUnbind(android.content.Intent intent) {
        instance = null;
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        instance = null;
        super.onDestroy();
    }

    public String getActivePackage() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null || root.getPackageName() == null) return "";
        return root.getPackageName().toString();
    }

    public String dumpVisibleTextJson(int maxItems) {
        JSONObject out = new JSONObject();
        JSONArray arr = new JSONArray();
        try {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root == null) {
                out.put("ok", false);
                out.put("error", "Aktiv ekran topilmadi.");
                return out.toString();
            }
            out.put("ok", true);
            out.put("package", root.getPackageName() != null ? root.getPackageName().toString() : "");
            Deque<AccessibilityNodeInfo> q = new ArrayDeque<>();
            q.add(root);
            while (!q.isEmpty() && arr.length() < maxItems) {
                AccessibilityNodeInfo node = q.poll();
                if (node == null) continue;
                CharSequence t = node.getText();
                CharSequence cd = node.getContentDescription();
                String label = (t != null && t.length() > 0) ? t.toString().trim()
                        : (cd != null && cd.length() > 0 ? cd.toString().trim() : "");
                if (!label.isEmpty() && label.length() <= 140) {
                    arr.put(label);
                }
                for (int i = 0; i < node.getChildCount(); i++) {
                    AccessibilityNodeInfo ch = node.getChild(i);
                    if (ch != null) q.add(ch);
                }
            }
            out.put("items", arr);
        } catch (Exception e) {
            try { out.put("ok", false); out.put("error", e.getMessage()); } catch (Exception ignored) {}
        }
        return out.toString();
    }

    public boolean clickByText(String query) {
        if (query == null || query.trim().isEmpty()) return false;
        String target = query.trim().toLowerCase(Locale.ROOT);
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;

        Deque<AccessibilityNodeInfo> q = new ArrayDeque<>();
        q.add(root);
        AccessibilityNodeInfo bestPartial = null;

        while (!q.isEmpty()) {
            AccessibilityNodeInfo node = q.poll();
            if (node == null) continue;
            CharSequence t = node.getText();
            CharSequence cd = node.getContentDescription();
            String s1 = t != null ? t.toString().trim().toLowerCase(Locale.ROOT) : "";
            String s2 = cd != null ? cd.toString().trim().toLowerCase(Locale.ROOT) : "";

            if (s1.equals(target) || s2.equals(target)) {
                if (performClickOrParent(node)) return true;
            } else if (bestPartial == null && (s1.contains(target) || s2.contains(target))) {
                bestPartial = node;
            }

            for (int i = 0; i < node.getChildCount(); i++) {
                AccessibilityNodeInfo ch = node.getChild(i);
                if (ch != null) q.add(ch);
            }
        }

        if (bestPartial != null) {
            return performClickOrParent(bestPartial);
        }
        return false;
    }

    private boolean performClickOrParent(AccessibilityNodeInfo node) {
        AccessibilityNodeInfo cur = node;
        int depth = 0;
        while (cur != null && depth < 6) {
            if (cur.isClickable()) {
                return cur.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            }
            cur = cur.getParent();
            depth++;
        }
        // Fallback: tap center of node bounds
        Rect r = new Rect();
        node.getBoundsInScreen(r);
        if (!r.isEmpty()) {
            return tap(r.centerX(), r.centerY());
        }
        return false;
    }

    public boolean typeIntoFocused(String text) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;

        AccessibilityNodeInfo target = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (target == null) {
            // Find first editable node
            Deque<AccessibilityNodeInfo> q = new ArrayDeque<>();
            q.add(root);
            while (!q.isEmpty()) {
                AccessibilityNodeInfo node = q.poll();
                if (node == null) continue;
                if (node.isEditable()) {
                    target = node;
                    break;
                }
                for (int i = 0; i < node.getChildCount(); i++) {
                    AccessibilityNodeInfo ch = node.getChild(i);
                    if (ch != null) q.add(ch);
                }
            }
        }
        if (target == null) return false;
        target.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text == null ? "" : text);
        return target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
    }

    public boolean tap(float x, float y) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        Path p = new Path();
        p.moveTo(x, y);
        GestureDescription.StrokeDescription stroke = new GestureDescription.StrokeDescription(p, 0, 80);
        GestureDescription gd = new GestureDescription.Builder().addStroke(stroke).build();
        return dispatchGesture(gd, null, null);
    }

    public boolean swipe(String direction) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        int w = getResources().getDisplayMetrics().widthPixels;
        int h = getResources().getDisplayMetrics().heightPixels;
        float x1 = w * 0.5f, y1 = h * 0.72f, x2 = w * 0.5f, y2 = h * 0.26f;
        String d = direction == null ? "down" : direction.toLowerCase(Locale.ROOT);
        if (d.contains("up") || d.contains("tepa")) {
            y1 = h * 0.28f; y2 = h * 0.75f;
        } else if (d.contains("left") || d.contains("chap")) {
            x1 = w * 0.82f; x2 = w * 0.18f; y1 = h * 0.5f; y2 = h * 0.5f;
        } else if (d.contains("right") || d.contains("o'ng") || d.contains("ong")) {
            x1 = w * 0.18f; x2 = w * 0.82f; y1 = h * 0.5f; y2 = h * 0.5f;
        }
        Path p = new Path();
        p.moveTo(x1, y1);
        p.lineTo(x2, y2);
        GestureDescription.StrokeDescription stroke = new GestureDescription.StrokeDescription(p, 0, 320);
        GestureDescription gd = new GestureDescription.Builder().addStroke(stroke).build();
        return dispatchGesture(gd, null, null);
    }

    public boolean doGlobal(String name) {
        String n = name == null ? "" : name.toLowerCase(Locale.ROOT);
        if (n.contains("home") || n.contains("uy")) return performGlobalAction(GLOBAL_ACTION_HOME);
        if (n.contains("back") || n.contains("orqa")) return performGlobalAction(GLOBAL_ACTION_BACK);
        if (n.contains("recent") || n.contains("oxirgi")) return performGlobalAction(GLOBAL_ACTION_RECENTS);
        if (n.contains("notif") || n.contains("bildirish")) return performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS);
        if (n.contains("quick") || n.contains("tezkor")) return performGlobalAction(GLOBAL_ACTION_QUICK_SETTINGS);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            if (n.contains("screen") || n.contains("skren")) return performGlobalAction(GLOBAL_ACTION_TAKE_SCREENSHOT);
            if (n.contains("lock") || n.contains("qulf")) return performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN);
        }
        return false;
    }
}
