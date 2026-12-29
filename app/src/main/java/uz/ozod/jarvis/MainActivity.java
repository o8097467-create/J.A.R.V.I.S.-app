package uz.ozod.jarvis;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.ActivityManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.AlarmClock;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

public class MainActivity extends AppCompatActivity {

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private PermissionRequest pendingWebPermission;

    private final ActivityResultLauncher<String> audioPermLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
                if (pendingWebPermission != null) {
                    if (granted) {
                        pendingWebPermission.grant(pendingWebPermission.getResources());
                    } else {
                        pendingWebPermission.deny();
                        Toast.makeText(this, "Mikrofon ruxsati berilmadi.", Toast.LENGTH_SHORT).show();
                    }
                    pendingWebPermission = null;
                }
            });

    private final ActivityResultLauncher<Intent> fileChooserLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (filePathCallback == null) return;
                Uri[] uris = null;
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                    Uri dataUri = result.getData().getData();
                    if (dataUri != null) {
                        uris = new Uri[]{dataUri};
                    }
                }
                filePathCallback.onReceiveValue(uris);
                filePathCallback = null;
            });

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(0xFF050911);
        window.setNavigationBarColor(0xFF050911);

        webView = new WebView(this);
        webView.setBackgroundColor(0xFF050911);
        setContentView(webView);

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new JarvisNativeBridge(this), "JarvisNative");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
                if ("file".equals(scheme) || "about".equals(scheme) || "data".equals(scheme)) {
                    return false;
                }
                if ("https".equals(scheme) || "http".equals(scheme) || "tg".equals(scheme)
                        || "mailto".equals(scheme) || "tel".equals(scheme)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "Ilova topilmadi: " + scheme, Toast.LENGTH_SHORT).show();
                    }
                    return true;
                }
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    boolean needsAudio = false;
                    for (String res : request.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                            needsAudio = true;
                            break;
                        }
                    }
                    if (!needsAudio) {
                        request.deny();
                        return;
                    }
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                            == PackageManager.PERMISSION_GRANTED) {
                        request.grant(request.getResources());
                    } else {
                        pendingWebPermission = request;
                        audioPermLauncher.launch(Manifest.permission.RECORD_AUDIO);
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView wv, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                try {
                    Intent intent = params.createIntent();
                    fileChooserLauncher.launch(intent);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    Toast.makeText(MainActivity.this, "Fayl tanlagichni ochib bo'lmadi.", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                }
            }
        });

        webView.loadUrl("file:///android_asset/www/index.html");
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    /* =================================================================
       Native Android Control Bridge (window.JarvisNative)
       ================================================================= */
    public static class JarvisNativeBridge {
        private final Context ctx;
        private final Map<String, String[]> aliases = new HashMap<>();

        JarvisNativeBridge(Context ctx) {
            this.ctx = ctx.getApplicationContext();
            aliases.put("instagram", new String[]{"com.instagram.android"});
            aliases.put("insta", new String[]{"com.instagram.android"});
            aliases.put("capcut", new String[]{"com.lemon.lvoverseas", "com.lemon.lv"});
            aliases.put("youtube", new String[]{"com.google.android.youtube"});
            aliases.put("yt", new String[]{"com.google.android.youtube"});
            aliases.put("telegram", new String[]{"org.telegram.messenger", "org.telegram.plus"});
            aliases.put("tg", new String[]{"org.telegram.messenger"});
            aliases.put("tiktok", new String[]{"com.zhiliaoapp.musically", "com.ss.android.ugc.trill"});
            aliases.put("pubg", new String[]{"com.tencent.ig", "com.pubg.imobile", "com.pubg.krmobile"});
            aliases.put("chrome", new String[]{"com.android.chrome"});
            aliases.put("whatsapp", new String[]{"com.whatsapp"});
            aliases.put("spotify", new String[]{"com.spotify.music"});
            aliases.put("play", new String[]{"com.android.vending"});
        }

        @JavascriptInterface
        public boolean isNative() {
            return true;
        }

        @JavascriptInterface
        public String getDeviceStatus() {
            JSONObject obj = new JSONObject();
            try {
                IntentFilter filter = new IntentFilter(Intent.ACTION_BATTERY_CHANGED);
                Intent battery = ctx.registerReceiver(null, filter);
                int level = battery != null ? battery.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) : -1;
                int scale = battery != null ? battery.getIntExtra(BatteryManager.EXTRA_SCALE, 100) : 100;
                int pct = (level >= 0 && scale > 0) ? Math.round((level * 100f) / scale) : -1;
                int status = battery != null ? battery.getIntExtra(BatteryManager.EXTRA_STATUS, -1) : -1;
                boolean charging = status == BatteryManager.BATTERY_STATUS_CHARGING
                        || status == BatteryManager.BATTERY_STATUS_FULL;

                ActivityManager am = (ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE);
                ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
                if (am != null) am.getMemoryInfo(mi);

                obj.put("ok", true);
                obj.put("batteryPct", pct);
                obj.put("charging", charging);
                obj.put("model", Build.MANUFACTURER + " " + Build.MODEL);
                obj.put("android", Build.VERSION.RELEASE);
                obj.put("ramAvailMb", mi.availMem / (1024 * 1024));
                obj.put("ramTotalMb", mi.totalMem / (1024 * 1024));
            } catch (Exception e) {
                try { obj.put("ok", false); obj.put("error", e.getMessage()); } catch (Exception ignored) {}
            }
            return obj.toString();
        }

        @JavascriptInterface
        public String launchApp(String rawName) {
            try {
                String q = rawName == null ? "" : rawName.trim().toLowerCase(Locale.ROOT);
                if (q.isEmpty()) return "Ilova nomi bo'sh.";

                // Special system intents
                if (q.contains("kamera") || q.contains("camera")) {
                    Intent i = new Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(i);
                    return "OK: Kamera ochildi.";
                }
                if (q.contains("sozlama") || q.contains("settings")) {
                    return openSystemPage("settings");
                }
                if (q.contains("galereya") || q.contains("gallery") || q.contains("rasm")) {
                    Intent i = new Intent(Intent.ACTION_VIEW);
                    i.setType("image/*");
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(i);
                    return "OK: Galereya ochildi.";
                }
                if (q.contains("telefon") || q.contains("qo'ng'iroq") || q.contains("dialer")) {
                    Intent i = new Intent(Intent.ACTION_DIAL);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(i);
                    return "OK: Qo'ng'iroq oynasi ochildi.";
                }

                PackageManager pm = ctx.getPackageManager();
                // 1. Check known aliases
                for (Map.Entry<String, String[]> entry : aliases.entrySet()) {
                    if (q.contains(entry.getKey())) {
                        for (String pkg : entry.getValue()) {
                            Intent launch = pm.getLaunchIntentForPackage(pkg);
                            if (launch != null) {
                                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                                ctx.startActivity(launch);
                                return "OK: " + entry.getKey() + " ochildi.";
                            }
                        }
                    }
                }

                // 2. Search installed launcher apps by display label
                Intent mainIntent = new Intent(Intent.ACTION_MAIN, null);
                mainIntent.addCategory(Intent.CATEGORY_LAUNCHER);
                List<ResolveInfo> apps = pm.queryIntentActivities(mainIntent, 0);
                for (ResolveInfo ri : apps) {
                    String label = String.valueOf(ri.loadLabel(pm)).toLowerCase(Locale.ROOT);
                    String pkg = ri.activityInfo.packageName;
                    if (label.contains(q) || pkg.toLowerCase(Locale.ROOT).equals(q)) {
                        Intent launch = pm.getLaunchIntentForPackage(pkg);
                        if (launch != null) {
                            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            ctx.startActivity(launch);
                            return "OK: " + ri.loadLabel(pm) + " ochildi.";
                        }
                    }
                }
                return "ERR: '" + rawName + "' ilovasi telefoningizda topilmadi.";
            } catch (Exception e) {
                return "ERR: Ochib bo'lmadi — " + e.getMessage();
            }
        }

        @JavascriptInterface
        public String listApps() {
            JSONArray arr = new JSONArray();
            try {
                PackageManager pm = ctx.getPackageManager();
                Intent mainIntent = new Intent(Intent.ACTION_MAIN, null);
                mainIntent.addCategory(Intent.CATEGORY_LAUNCHER);
                List<ResolveInfo> apps = pm.queryIntentActivities(mainIntent, 0);
                for (ResolveInfo ri : apps) {
                    if ((ri.activityInfo.applicationInfo.flags & ApplicationInfo.FLAG_SYSTEM) != 0) continue;
                    JSONObject o = new JSONObject();
                    o.put("name", String.valueOf(ri.loadLabel(pm)));
                    o.put("pkg", ri.activityInfo.packageName);
                    arr.put(o);
                    if (arr.length() >= 40) break;
                }
            } catch (Exception ignored) {}
            return arr.toString();
        }

        @JavascriptInterface
        public String setTorch(boolean enable) {
            try {
                CameraManager cm = (CameraManager) ctx.getSystemService(Context.CAMERA_SERVICE);
                if (cm == null) return "ERR: Kamera moduli topilmadi.";
                for (String id : cm.getCameraIdList()) {
                    CameraCharacteristics cc = cm.getCameraCharacteristics(id);
                    Boolean hasFlash = cc.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                    Integer facing = cc.get(CameraCharacteristics.LENS_FACING);
                    if (Boolean.TRUE.equals(hasFlash) && facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) {
                        cm.setTorchMode(id, enable);
                        return enable ? "OK: Fonar yoqildi." : "OK: Fonar o'chirildi.";
                    }
                }
                return "ERR: Ushbu qurilmada chiroq (flash) topilmadi.";
            } catch (Exception e) {
                return "ERR: Fonar xatosi — " + e.getMessage();
            }
        }

        @JavascriptInterface
        public String adjustVolume(String mode) {
            try {
                AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return "ERR: Audio menejer topilmadi.";
                String m = mode == null ? "" : mode.toLowerCase(Locale.ROOT);
                if ("up".equals(m)) {
                    am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI);
                    return "OK: Ovoz balandlashtirildi.";
                } else if ("down".equals(m)) {
                    am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI);
                    return "OK: Ovoz pasaytirildi.";
                } else if ("mute".equals(m)) {
                    am.setStreamVolume(AudioManager.STREAM_MUSIC, 0, AudioManager.FLAG_SHOW_UI);
                    return "OK: Ovoz o'chirildi.";
                } else if ("max".equals(m)) {
                    int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                    am.setStreamVolume(AudioManager.STREAM_MUSIC, max, AudioManager.FLAG_SHOW_UI);
                    return "OK: Ovoz maksimumga qo'yildi.";
                }
                return "ERR: Noma'lum ovoz buyrug'i.";
            } catch (Exception e) {
                return "ERR: Ovoz xatosi — " + e.getMessage();
            }
        }

        @JavascriptInterface
        public String openSystemPage(String page) {
            try {
                String p = page == null ? "settings" : page.toLowerCase(Locale.ROOT);
                String action = Settings.ACTION_SETTINGS;
                if (p.contains("wifi") || p.contains("wi-fi")) action = Settings.ACTION_WIFI_SETTINGS;
                else if (p.contains("bluetooth")) action = Settings.ACTION_BLUETOOTH_SETTINGS;
                else if (p.contains("sound") || p.contains("ovoz")) action = Settings.ACTION_SOUND_SETTINGS;
                else if (p.contains("display") || p.contains("ekran") || p.contains("yorug")) action = Settings.ACTION_DISPLAY_SETTINGS;
                else if (p.contains("battery") || p.contains("batareya")) action = Settings.ACTION_BATTERY_SAVER_SETTINGS;
                else if (p.contains("access")) action = Settings.ACTION_ACCESSIBILITY_SETTINGS;
                else if (p.contains("app")) action = Settings.ACTION_APPLICATION_SETTINGS;

                Intent i = new Intent(action);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
                return "OK: Tizim sahifasi ochildi (" + p + ").";
            } catch (Exception e) {
                return "ERR: Sahifa ochilmadi — " + e.getMessage();
            }
        }

        @JavascriptInterface
        public String shareText(String text) {
            try {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                i.putExtra(Intent.EXTRA_TEXT, text == null ? "" : text);
                Intent chooser = Intent.createChooser(i, "Ulashish (J.A.R.V.I.S.)");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(chooser);
                return "OK: Ulashish oynasi ochildi.";
            } catch (Exception e) {
                return "ERR: Ulashish xatosi — " + e.getMessage();
            }
        }

        @JavascriptInterface
        public String openSearch(String query, String target) {
            try {
                String enc = Uri.encode(query == null ? "" : query);
                String url = "youtube".equals(target)
                        ? "https://www.youtube.com/results?search_query=" + enc
                        : "https://www.google.com/search?q=" + enc;
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
                return "OK: Qidiruv ochildi (" + query + ").";
            } catch (Exception e) {
                return "ERR: Qidiruv ochilmadi — " + e.getMessage();
            }
        }

        @JavascriptInterface
        public String dialNumber(String phone) {
            try {
                String clean = phone == null ? "" : phone.replaceAll("[^0-9+*#]", "");
                Intent i = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + clean));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
                return "OK: Qo'ng'iroq oynasi ochildi (" + clean + ").";
            } catch (Exception e) {
                return "ERR: Raqam terilmadi — " + e.getMessage();
            }
        }

        @JavascriptInterface
        public String setAlarm(int hour, int minute, String label) {
            try {
                Intent i = new Intent(AlarmClock.ACTION_SET_ALARM)
                        .putExtra(AlarmClock.EXTRA_HOUR, Math.max(0, Math.min(23, hour)))
                        .putExtra(AlarmClock.EXTRA_MINUTES, Math.max(0, Math.min(59, minute)))
                        .putExtra(AlarmClock.EXTRA_MESSAGE, label == null ? "J.A.R.V.I.S. budilnik" : label)
                        .putExtra(AlarmClock.EXTRA_SKIP_UI, false);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
                return String.format(Locale.ROOT, "OK: Budilnik %02d:%02d ga sozlandi.", hour, minute);
            } catch (Exception e) {
                return "ERR: Budilnik o'rnatilmadi — " + e.getMessage();
            }
        }

        @JavascriptInterface
        public void vibrate(int ms) {
            try {
                Vibrator v = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
                if (v == null) return;
                long dur = Math.max(20, Math.min(800, ms));
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    v.vibrate(VibrationEffect.createOneShot(dur, VibrationEffect.DEFAULT_AMPLITUDE));
                } else {
                    v.vibrate(dur);
                }
            } catch (Exception ignored) {}
        }

        /* -------------------------------------------------------------
           v3.0 AUTOPILOT (AccessibilityService) + Extra OS Controls
           ------------------------------------------------------------- */
        @JavascriptInterface
        public boolean isAutopilotEnabled() {
            return JarvisAccessibilityService.isConnected();
        }

        @JavascriptInterface
        public String openAutopilotSettings() {
            return openSystemPage("accessibility");
        }

        @JavascriptInterface
        public String getScreenText() {
            JarvisAccessibilityService svc = JarvisAccessibilityService.getInstance();
            if (svc == null) return "{\"ok\":false,\"error\":\"Avtopilot ruxsati yoqilmagan\"}";
            return svc.dumpVisibleTextJson(80);
        }

        @JavascriptInterface
        public String clickOnScreen(String text) {
            JarvisAccessibilityService svc = JarvisAccessibilityService.getInstance();
            if (svc == null) return "ERR: Avtopilot ruxsatini yoqing (Maxsus imkoniyatlar).";
            boolean ok = svc.clickByText(text);
            return ok ? "OK: '" + text + "' bosildi." : "ERR: Ekranda '" + text + "' topilmadi.";
        }

        @JavascriptInterface
        public String typeOnScreen(String text) {
            JarvisAccessibilityService svc = JarvisAccessibilityService.getInstance();
            if (svc == null) return "ERR: Avtopilot ruxsatini yoqing (Maxsus imkoniyatlar).";
            boolean ok = svc.typeIntoFocused(text);
            return ok ? "OK: Matn yozildi." : "ERR: Aktiv matn maydoni topilmadi.";
        }

        @JavascriptInterface
        public String scrollScreen(String direction) {
            JarvisAccessibilityService svc = JarvisAccessibilityService.getInstance();
            if (svc == null) return "ERR: Avtopilot ruxsatini yoqing (Maxsus imkoniyatlar).";
            boolean ok = svc.swipe(direction);
            return ok ? "OK: Ekran aylantirildi (" + direction + ")." : "ERR: Aylantirib bo'lmadi.";
        }

        @JavascriptInterface
        public String tapScreen(float x, float y) {
            JarvisAccessibilityService svc = JarvisAccessibilityService.getInstance();
            if (svc == null) return "ERR: Avtopilot ruxsatini yoqing.";
            return svc.tap(x, y) ? "OK: Bosildi." : "ERR: Bosib bo'lmadi.";
        }

        @JavascriptInterface
        public String globalAction(String name) {
            JarvisAccessibilityService svc = JarvisAccessibilityService.getInstance();
            if (svc == null) return "ERR: Avtopilot ruxsatini yoqing (Maxsus imkoniyatlar).";
            boolean ok = svc.doGlobal(name);
            return ok ? "OK: Bajarildi (" + name + ")." : "ERR: Harakat qo'llab-quvvatlanmadi: " + name;
        }

        @JavascriptInterface
        public String setClipboard(String text) {
            try {
                ClipboardManager cm = (ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm == null) return "ERR: Bufer topilmadi.";
                cm.setPrimaryClip(ClipData.newPlainText("jarvis", text == null ? "" : text));
                return "OK: Buferga nusxalandi.";
            } catch (Exception e) {
                return "ERR: " + e.getMessage();
            }
        }

        @JavascriptInterface
        public String getClipboard() {
            try {
                ClipboardManager cm = (ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm == null || !cm.hasPrimaryClip()) return "";
                ClipData cd = cm.getPrimaryClip();
                if (cd == null || cd.getItemCount() == 0) return "";
                CharSequence t = cd.getItemAt(0).coerceToText(ctx);
                return t == null ? "" : t.toString();
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public String sendSms(String phone, String body) {
            try {
                String clean = phone == null ? "" : phone.replaceAll("[^0-9+*#]", "");
                Intent i = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + clean));
                i.putExtra("sms_body", body == null ? "" : body);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
                return "OK: SMS oynasi ochildi.";
            } catch (Exception e) {
                return "ERR: SMS ochilmadi — " + e.getMessage();
            }
        }

        @JavascriptInterface
        public String openVideoCamera() {
            try {
                Intent i = new Intent(MediaStore.INTENT_ACTION_VIDEO_CAMERA);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
                return "OK: Video kamera ochildi.";
            } catch (Exception e) {
                return "ERR: Video kamera ochilmadi — " + e.getMessage();
            }
        }

        @JavascriptInterface
        public String openSocialProfile(String platform, String username) {
            try {
                String user = username == null ? "" : username.replace("@", "").trim();
                String url = "telegram".equalsIgnoreCase(platform)
                        ? "https://t.me/" + user
                        : "https://www.instagram.com/" + user + "/";
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
                return "OK: Profil ochildi (" + platform + ": @" + user + ").";
            } catch (Exception e) {
                return "ERR: Profil ochilmadi — " + e.getMessage();
            }
        }

        @JavascriptInterface
        public String runAutopilotSequence(String jsonSteps) {
            try {
                JSONArray arr = new JSONArray(jsonSteps);
                Handler h = new Handler(Looper.getMainLooper());
                long delay = 0;
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject step = arr.getJSONObject(i);
                    String type = step.optString("type", "");
                    String val = step.optString("value", "");
                    long waitMs = Math.max(0, step.optLong("waitMs", 900));
                    final long runAt = delay;
                    h.postDelayed(() -> {
                        try {
                            switch (type) {
                                case "open_app": launchApp(val); break;
                                case "click": clickOnScreen(val); break;
                                case "type": typeOnScreen(val); break;
                                case "scroll": scrollScreen(val); break;
                                case "global": globalAction(val); break;
                                case "clipboard": setClipboard(val); break;
                                case "torch_on": setTorch(true); break;
                                case "torch_off": setTorch(false); break;
                            }
                        } catch (Exception ignored) {}
                    }, runAt);
                    delay += waitMs;
                }
                return "OK: " + arr.length() + " bosqichli avtopilot boshlandi.";
            } catch (Exception e) {
                return "ERR: Avtopilot xatosi — " + e.getMessage();
            }
        }
    }
}
