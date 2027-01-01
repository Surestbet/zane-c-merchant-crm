package com.zanecmerchant.crm;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
    private static final String CRM_URL = "https://surestbet.github.io/zane-c-merchant-crm/";
    private static final String SUPABASE_URL = "https://pkgxchjqghscdybpjycb.supabase.co";
    private static final String SUPABASE_ANON_KEY = "sb_publishable_9J1zUnt6nz6iHTjZhxmvxQ_fQdsNRYa";
    private static final int FILE_CHOOSER_REQUEST = 4102;
    private static final int NOTIFICATION_PERMISSION_REQUEST = 5100;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private String pendingUserId;
    private String pendingAccessToken;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);
        webView.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setDatabaseEnabled(true);
        webView.getSettings().setLoadWithOverviewMode(true);
        webView.getSettings().setUseWideViewPort(true);
        webView.getSettings().setSupportZoom(false);
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setJavaScriptCanOpenWindowsAutomatically(true);
        webView.getSettings().setSupportMultipleWindows(false);
        webView.addJavascriptInterface(new NativePushBridge(), "AndroidFcm");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return openUrl(request.getUrl());
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return openUrl(Uri.parse(url));
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_CHOOSER_REQUEST);
                    return true;
                } catch (ActivityNotFoundException exception) {
                    filePathCallback = null;
                    return false;
                }
            }
        });
        setContentView(webView);
        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(CRM_URL);
        }
    }

    private class NativePushBridge {
        @JavascriptInterface
        public void enable(String userId, String accessToken) {
            if (userId == null || accessToken == null || accessToken.isEmpty()) {
                reportPushResult(false, "Please sign in again before enabling notifications.");
                return;
            }
            pendingUserId = userId;
            pendingAccessToken = accessToken;
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33
                        && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION_REQUEST);
                } else {
                    registerCurrentDevice();
                }
            });
        }
    }

    private void registerCurrentDevice() {
        final String userId = pendingUserId;
        final String accessToken = pendingAccessToken;
        if (userId == null || accessToken == null) {
            reportPushResult(false, "Please sign in again and retry.");
            return;
        }
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
            if (!task.isSuccessful() || task.getResult() == null) {
                reportPushResult(false, "Could not get this phone's notification token. Please try again.");
                return;
            }
            final String token = task.getResult();
            new Thread(() -> {
                HttpURLConnection connection = null;
                try {
                    URL url = new URL(SUPABASE_URL + "/rest/v1/fcm_tokens?on_conflict=token");
                    connection = (HttpURLConnection) url.openConnection();
                    connection.setRequestMethod("POST");
                    connection.setConnectTimeout(15000);
                    connection.setReadTimeout(15000);
                    connection.setDoOutput(true);
                    connection.setRequestProperty("Content-Type", "application/json");
                    connection.setRequestProperty("apikey", SUPABASE_ANON_KEY);
                    connection.setRequestProperty("Authorization", "Bearer " + accessToken);
                    connection.setRequestProperty("Prefer", "resolution=merge-duplicates,return=minimal");
                    JSONObject body = new JSONObject();
                    body.put("user_id", userId);
                    body.put("token", token);
                    body.put("platform", "android");
                    java.text.SimpleDateFormat formatter = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US);
                    formatter.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
                    body.put("updated_at", formatter.format(new java.util.Date()));
                    byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
                    try (OutputStream output = connection.getOutputStream()) { output.write(bytes); }
                    int status = connection.getResponseCode();
                    if (status >= 200 && status < 300) {
                        reportPushResult(true, "Android notifications are enabled on this phone.");
                    } else {
                        reportPushResult(false, "Could not save this phone for notifications (HTTP " + status + "). Please try again.");
                    }
                } catch (Exception error) {
                    reportPushResult(false, "Could not enable Android notifications. Please check your connection and try again.");
                } finally {
                    if (connection != null) connection.disconnect();
                }
            }).start();
        });
    }

    private void reportPushResult(boolean success, String message) {
        runOnUiThread(() -> {
            if (webView != null) {
                String js = "window.__zaneFcmResult && window.__zaneFcmResult("
                        + success + "," + JSONObject.quote(message) + ");";
                webView.evaluateJavascript(js, null);
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == NOTIFICATION_PERMISSION_REQUEST) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                registerCurrentDevice();
            } else {
                reportPushResult(false, "Notification permission was not allowed. Enable it in Android Settings to continue.");
            }
        }
    }

    private boolean openUrl(Uri uri) {
        String scheme = uri.getScheme();
        String host = uri.getHost();
        boolean trustedHttpsHost = "https".equalsIgnoreCase(scheme)
                && ("surestbet.github.io".equalsIgnoreCase(host)
                || "pkgxchjqghscdybpjycb.supabase.co".equalsIgnoreCase(host));
        if (trustedHttpsHost) return false;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException ignored) {
            return false;
        }
        return true;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST && filePathCallback != null) {
            Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (filePathCallback != null) filePathCallback.onReceiveValue(null);
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
        }
        super.onDestroy();
    }
}
