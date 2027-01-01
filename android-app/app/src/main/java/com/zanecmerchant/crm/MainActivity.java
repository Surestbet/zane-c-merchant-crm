package com.zanecmerchant.crm;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import androidx.browser.customtabs.CustomTabsIntent;

public class MainActivity extends Activity {
    private static final String CRM_URL = "https://surestbet.github.io/zane-c-merchant-crm/";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        CustomTabsIntent tabs = new CustomTabsIntent.Builder()
            .setShowTitle(true)
            .build();
        tabs.launchUrl(this, Uri.parse(CRM_URL));
        finish();
    }
}
