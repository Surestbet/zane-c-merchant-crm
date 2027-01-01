package com.zanecmerchant.crm;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

public class MainActivity extends Activity {
    private static final String CRM_URL = "https://surestbet.github.io/zane-c-merchant-crm/";
    private static final String SUPABASE_HOST = "pkgxchjqghscdybpjycb.supabase.co";
    private static final int FILE_CHOOSER_REQUEST = 4102;

    private WebView webView;
    private SwipeRefreshLayout swipeRefreshLayout;
    private ValueCallback<Uri[]> filePathCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        swipeRefreshLayout = new SwipeRefreshLayout(this);
        webView = new WebView(this);
        swipeRefreshLayout.setColorSchemeResources(android.R.color.holo_blue_dark,
                android.R.color.holo_blue_light);
        swipeRefreshLayout.setDistanceToTriggerSync(180);
        swipeRefreshLayout.setOnRefreshListener(() -> {
            if (webView == null) {
                swipeRefreshLayout.setRefreshing(false);
                return;
            }
            // Refresh the active CRM page through its own existing refresh control.
            // Do not reload the WebView: that would restart authentication and show
            // the full-screen "Loading your CRM" screen.
            String refreshCurrentPage = "(function(){"
                    + "var buttons=Array.from(document.querySelectorAll('button'));"
                    + "var refresh=buttons.find(function(button){"
                    + "var label=(button.innerText||button.textContent||'').trim().toLowerCase();"
                    + "var visible=!!(button.offsetWidth||button.offsetHeight||button.getClientRects().length);"
                    + "return visible&&!button.disabled&&label.indexOf('refresh')===0;"
                    + "});"
                    + "if(!refresh)return false;"
                    + "refresh.click();return true;"
                    + "})()";
            webView.evaluateJavascript(refreshCurrentPage, value -> {
                if (!"true".equals(value)) {
                    swipeRefreshLayout.setRefreshing(false);
                    return;
                }
                new Handler(Looper.getMainLooper()).postDelayed(
                        () -> swipeRefreshLayout.setRefreshing(false), 1800);
            });
        });
        swipeRefreshLayout.setOnChildScrollUpCallback(
                (parent, child) -> webView != null && webView.canScrollVertically(-1));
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
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                swipeRefreshLayout.setRefreshing(false);
            }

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

        swipeRefreshLayout.addView(webView,
                new SwipeRefreshLayout.LayoutParams(
                        SwipeRefreshLayout.LayoutParams.MATCH_PARENT,
                        SwipeRefreshLayout.LayoutParams.MATCH_PARENT));
        setContentView(swipeRefreshLayout);
        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(CRM_URL);
        }
    }

    private boolean openUrl(Uri uri) {
        String scheme = uri.getScheme();
        String host = uri.getHost();
        boolean trustedHttpsHost = "https".equalsIgnoreCase(scheme)
                && ("surestbet.github.io".equalsIgnoreCase(host)
                || SUPABASE_HOST.equalsIgnoreCase(host));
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
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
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