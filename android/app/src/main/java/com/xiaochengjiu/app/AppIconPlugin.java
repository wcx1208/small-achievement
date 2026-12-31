package com.xiaochengjiu.app;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;

import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.content.pm.ShortcutManagerCompat;
import androidx.core.graphics.drawable.IconCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 原生桌面图标插件：
 * 1. 通过 <activity-alias> + PackageManager 真正在桌面切换 4 套预设图标。
 *    默认 alias 沿用原 .MainActivity 组件名，真正宿主为始终启用的 .AppHostActivity，
 *    最大限度保护从 v1.13.1 覆盖升级用户的桌面图标槽位。
 *    Android 13+ 使用 setComponentEnabledSettings 原子切换；旧版先启用目标再禁用其余并具备失败自愈。
 * 2. 通过 ShortcutManagerCompat.requestPinShortcut 将用户相册裁切的任意自定义图固定为桌面自定义快捷方式。
 */
@CapacitorPlugin(name = "AppIcon")
public class AppIconPlugin extends Plugin {

    private static final String DEFAULT_PRESET = "default";
    private static final Map<String, String> PRESET_ALIASES = new LinkedHashMap<>();
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());

    static {
        PRESET_ALIASES.put("default", ".MainActivity");
        PRESET_ALIASES.put("sunrise", ".LauncherSunrise");
        PRESET_ALIASES.put("aurora", ".LauncherAurora");
        PRESET_ALIASES.put("moonlight", ".LauncherMoonlight");
    }

    private ComponentName componentFor(Context context, String aliasSuffix) {
        return new ComponentName(context.getPackageName(), context.getPackageName() + aliasSuffix);
    }

    private boolean isAliasEnabled(PackageManager pm, ComponentName cn, boolean isDefault) {
        int state = pm.getComponentEnabledSetting(cn);
        if (state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) {
            return true;
        }
        if (state == PackageManager.COMPONENT_ENABLED_STATE_DISABLED) {
            return false;
        }
        return isDefault;
    }

    private boolean isRequestPinShortcutSupportedSafe(Context context) {
        try {
            return ShortcutManagerCompat.isRequestPinShortcutSupported(context);
        } catch (Exception ignored) {
            return false;
        }
    }

    /**
     * 读取并自愈当前启用的 LAUNCHER alias，确保始终严格只有一个入口处于 enabled。
     */
    private String resolveAndHealActivePreset(Context context) {
        PackageManager pm = context.getPackageManager();
        String firstEnabled = null;
        int enabledCount = 0;

        for (Map.Entry<String, String> entry : PRESET_ALIASES.entrySet()) {
            String key = entry.getKey();
            ComponentName cn = componentFor(context, entry.getValue());
            if (isAliasEnabled(pm, cn, DEFAULT_PRESET.equals(key))) {
                enabledCount++;
                if (firstEnabled == null) {
                    firstEnabled = key;
                }
            }
        }

        if (enabledCount == 1 && firstEnabled != null) {
            return firstEnabled;
        }

        String target = firstEnabled != null ? firstEnabled : DEFAULT_PRESET;
        applyPresetInternal(context, target);
        return target;
    }

    /**
     * API 33+ 走原子批量切换；旧版先启用目标 alias 再禁用其余，发生异常时尝试自愈保证至少有一个桌面入口。
     */
    private void applyPresetInternal(Context context, String preset) {
        PackageManager pm = context.getPackageManager();
        String targetAlias = PRESET_ALIASES.get(preset);
        if (targetAlias == null) {
            throw new IllegalArgumentException("Unsupported icon preset: " + preset);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            List<PackageManager.ComponentEnabledSetting> settings = new ArrayList<>();
            for (Map.Entry<String, String> entry : PRESET_ALIASES.entrySet()) {
                int newState = preset.equals(entry.getKey())
                        ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED
                        : PackageManager.COMPONENT_ENABLED_STATE_DISABLED;
                settings.add(new PackageManager.ComponentEnabledSetting(
                        componentFor(context, entry.getValue()),
                        newState,
                        PackageManager.DONT_KILL_APP
                ));
            }
            pm.setComponentEnabledSettings(settings);
            return;
        }

        ComponentName targetCn = componentFor(context, targetAlias);
        pm.setComponentEnabledSetting(
                targetCn,
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                PackageManager.DONT_KILL_APP
        );

        try {
            for (Map.Entry<String, String> entry : PRESET_ALIASES.entrySet()) {
                if (!preset.equals(entry.getKey())) {
                    ComponentName otherCn = componentFor(context, entry.getValue());
                    pm.setComponentEnabledSetting(
                            otherCn,
                            PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                            PackageManager.DONT_KILL_APP
                    );
                }
            }
        } catch (RuntimeException e) {
            // 若禁用阶段异常，确保目标仍为 enabled 避免桌面入口丢失
            try {
                pm.setComponentEnabledSetting(
                        targetCn,
                        PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                        PackageManager.DONT_KILL_APP
                );
            } catch (RuntimeException ignored) {
                /* ignore secondary error */
            }
            throw e;
        }
    }

    @PluginMethod
    public void getIconState(PluginCall call) {
        try {
            Context context = getContext();
            String active = resolveAndHealActivePreset(context);
            JSArray presets = new JSArray();
            for (String key : PRESET_ALIASES.keySet()) {
                presets.put(key);
            }
            JSObject ret = new JSObject();
            ret.put("activePreset", active);
            ret.put("supportedPresets", presets);
            ret.put("canPinShortcut", isRequestPinShortcutSupportedSafe(context));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("无法读取桌面图标状态", e);
        }
    }

    @PluginMethod
    public void setPresetIcon(PluginCall call) {
        String preset = call.getString("preset", DEFAULT_PRESET);
        if (preset == null || !PRESET_ALIASES.containsKey(preset)) {
            call.reject("不支持的图标预设：" + preset);
            return;
        }
        try {
            Context context = getContext();
            applyPresetInternal(context, preset);
            JSObject ret = new JSObject();
            ret.put("activePreset", preset);
            ret.put("canPinShortcut", isRequestPinShortcutSupportedSafe(context));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("切换桌面图标失败", e);
        }
    }

    @PluginMethod
    public void pinCustomShortcut(PluginCall call) {
        String rawDataUrl = call.getString("imageDataUrl");
        String label = call.getString("label", "小成就");
        if (label == null || label.trim().isEmpty()) {
            label = "小成就";
        } else {
            label = label.trim();
            if (label.length() > 16) label = label.substring(0, 16);
        }
        if (rawDataUrl == null || rawDataUrl.trim().isEmpty()) {
            call.reject("缺少自定义图标图片数据");
            return;
        }

        Context context = getContext();
        if (!isRequestPinShortcutSupportedSafe(context)) {
            JSObject ret = new JSObject();
            ret.put("supported", false);
            ret.put("requested", false);
            ret.put("message", "当前桌面启动器不支持创建自定义图标快捷方式（或系统未授予权限）");
            call.resolve(ret);
            return;
        }

        final String finalLabel = label;
        final String payload = rawDataUrl;
        EXECUTOR.execute(() -> {
            Bitmap source = null;
            Bitmap formatted = null;
            try {
                byte[] bytes = decodeDataUrlBytes(payload);
                if (bytes == null || bytes.length == 0) {
                    postReject(call, "图标图片格式无法解析");
                    return;
                }
                source = decodeSampledBitmap(bytes, 512);
                if (source == null) {
                    postReject(call, "图标图片解码失败，请换一张 JPG / PNG 图片");
                    return;
                }

                final IconCompat iconCompat;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    formatted = buildAdaptiveSafeBitmap(source, 432);
                    iconCompat = IconCompat.createWithAdaptiveBitmap(formatted);
                } else {
                    formatted = buildCenterCropSquare(source, 256);
                    iconCompat = IconCompat.createWithBitmap(formatted);
                }

                String shortHash = sha256Short(bytes);
                String shortcutId = "xcj_custom_" + shortHash;

                Intent launchIntent = new Intent(context, AppHostActivity.class);
                launchIntent.setAction(Intent.ACTION_MAIN);
                launchIntent.addCategory(Intent.CATEGORY_LAUNCHER);
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);

                ShortcutInfoCompat shortcut = new ShortcutInfoCompat.Builder(context, shortcutId)
                        .setShortLabel(finalLabel)
                        .setLongLabel(finalLabel)
                        .setIcon(iconCompat)
                        .setIntent(launchIntent)
                        .build();

                MAIN_HANDLER.post(() -> {
                    try {
                        boolean requested = ShortcutManagerCompat.requestPinShortcut(context, shortcut, null);
                        JSObject ret = new JSObject();
                        ret.put("supported", true);
                        ret.put("requested", requested);
                        ret.put("message", requested
                                ? "已发起创建桌面快捷方式请求，请在系统弹窗点击「添加」（若无弹窗，请在系统设置开启「创建桌面快捷方式」权限）"
                                : "系统桌面未接受快捷方式请求，请检查「创建桌面快捷方式」权限");
                        call.resolve(ret);
                    } catch (SecurityException se) {
                        JSObject ret = new JSObject();
                        ret.put("supported", true);
                        ret.put("requested", false);
                        ret.put("message", "缺少桌面快捷方式权限，请在系统设置中允许「小成就」创建桌面快捷方式");
                        call.resolve(ret);
                    } catch (Exception ex) {
                        call.reject("创建桌面快捷方式失败", ex);
                    }
                });
            } catch (OutOfMemoryError oom) {
                postReject(call, "图片内存占用过高，请重新裁切后再试");
            } catch (Exception e) {
                postReject(call, "处理自定义图标失败：" + e.getMessage());
            } finally {
                if (source != null && source != formatted && !source.isRecycled()) {
                    source.recycle();
                }
            }
        });
    }

    private void postReject(PluginCall call, String message) {
        MAIN_HANDLER.post(() -> call.reject(message));
    }

    private byte[] decodeDataUrlBytes(String input) {
        String trimmed = input.trim();
        int comma = trimmed.indexOf(',');
        String b64 = comma >= 0 ? trimmed.substring(comma + 1) : trimmed;
        return Base64.decode(b64, Base64.DEFAULT);
    }

    private Bitmap decodeSampledBitmap(byte[] bytes, int targetSize) {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
            return null;
        }
        int sample = 1;
        while ((bounds.outWidth / sample) > targetSize * 2 || (bounds.outHeight / sample) > targetSize * 2) {
            sample *= 2;
        }
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
    }

    private Bitmap buildCenterCropSquare(Bitmap src, int size) {
        Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        int sw = src.getWidth();
        int sh = src.getHeight();
        int minSide = Math.min(sw, sh);
        int left = (sw - minSide) / 2;
        int top = (sh - minSide) / 2;
        Rect srcRect = new Rect(left, top, left + minSide, top + minSide);
        RectF dstRect = new RectF(0, 0, size, size);
        canvas.drawBitmap(src, srcRect, dstRect, paint);
        return out;
    }

    private Bitmap buildAdaptiveSafeBitmap(Bitmap src, int size) {
        Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        canvas.drawColor(Color.parseColor("#12182B"));
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);

        int sw = src.getWidth();
        int sh = src.getHeight();
        int minSide = Math.min(sw, sh);
        int left = (sw - minSide) / 2;
        int top = (sh - minSide) / 2;
        Rect srcRect = new Rect(left, top, left + minSide, top + minSide);
        canvas.drawBitmap(src, srcRect, new RectF(0, 0, size, size), paint);
        return out;
    }

    private String sha256Short(byte[] data) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(data);
            StringBuilder sb = new StringBuilder(12);
            for (int i = 0; i < 6; i++) {
                sb.append(String.format("%02x", digest[i]));
            }
            return sb.toString();
        } catch (Exception e) {
            return String.valueOf(System.currentTimeMillis());
        }
    }
}
