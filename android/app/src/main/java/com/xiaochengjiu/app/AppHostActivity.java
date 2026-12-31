package com.xiaochengjiu.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

/**
 * 真正的宿主 Activity，始终保持 enabled 且不直接挂载 LAUNCHER 过滤器；
 * 默认桌面入口由名为 .MainActivity 的 activity-alias 承接，确保从 v1.13.1 覆盖升级时桌面图标槽位不丢失。
 */
public class AppHostActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WidgetSyncPlugin.class);
        registerPlugin(AppIconPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
