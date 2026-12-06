const { withAndroidStyles, withMainActivity } = require('expo/config-plugins');

/**
 * Android 15 enforces edge-to-edge. Set it up in MainActivity with the
 * non-deprecated inset-controller path so React Native's legacy window-color
 * helper can be removed, and keep light navigation icons on the dark theme.
 */
module.exports = function withAndroidEdgeToEdge(config) {
  config = withAndroidStyles(config, (config) => {
    const styles = config.modResults.resources.style ?? [];
    const appTheme = styles.find((style) => style.$?.name === 'AppTheme');
    if (!appTheme) return config;

    appTheme.item ??= [];
    for (const [name, value, attrs] of [
      ['android:windowLightNavigationBar', 'false'],
      ['android:statusBarColor', '@android:color/transparent'],
      ['android:navigationBarColor', '@android:color/transparent'],
      ['android:enforceNavigationBarContrast', 'false', { 'tools:targetApi': '29' }],
      ['expoEnforceNavigationBarContrast', 'false'],
      ['expoNavigationBarHidden', 'false'],
    ]) {
      const item = appTheme.item.find((entry) => entry.$?.name === name);
      if (item) {
        item._ = value;
        Object.assign(item.$, attrs ?? {});
      } else {
        appTheme.item.push({ _: value, $: { name, ...attrs } });
      }
    }
    return config;
  });

  return withMainActivity(config, (config) => {
    let contents = config.modResults.contents;
    contents = contents.replace(
      'import android.os.Bundle',
      'import android.os.Bundle\nimport android.view.WindowManager\nimport androidx.core.view.WindowCompat\nimport com.facebook.react.views.view.setEdgeToEdgeFeatureFlagOn'
    );
    contents = contents.replace(
      '    super.onCreate(null)',
      [
        '    super.onCreate(null)',
        '    // Keep React Native insets in sync without its deprecated window helper.',
        '    setEdgeToEdgeFeatureFlagOn()',
        '    // Edge-to-edge is enforced on Android 15; opt in explicitly for older releases.',
        '    if (Build.VERSION.SDK_INT < 35) {',
        '      WindowCompat.setDecorFitsSystemWindows(window, false)',
        '    }',
        '    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {',
        '      val attributes = window.attributes',
        '      attributes.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS',
        '      window.attributes = attributes',
        '    }',
      ].join('\n')
    );
    return { ...config, modResults: { ...config.modResults, contents } };
  });
};
