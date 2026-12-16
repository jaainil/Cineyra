const { AndroidConfig, CodeGenerator, withMainActivity } = require('expo/config-plugins');

/**
 * Android 12/13 (API 31-33) has an AOSP race in ActivityThread.syncTransferSplashscreenViewTransaction
 * that throws a NullPointerException in SurfaceControl.checkNotReleased() when an exit animation
 * listener transfers the starting window leash to the app process while the window is released or
 * backgrounded. Cineyra renders its own AnimatedSplash overlay in JS, so clearing the platform
 * exit animation listener lets WindowManager dismiss the starting window directly once our first
 * frame is ready without transferring the SurfaceControl leash.
 */
module.exports = function withAndroidSplashFix(config) {
  return withMainActivity(config, (config) => {
    const { modResults } = config;
    const isJava = modResults.language === 'java';

    const withBuildImport = AndroidConfig.CodeMod.addImports(
      modResults.contents,
      ['android.os.Build'],
      isJava
    );

    const snippet = isJava
      ? [
          '    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {',
          '      getSplashScreen().clearOnExitAnimationListener();',
          '    }',
        ].join('\n')
      : [
          '    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {',
          '      splashScreen.clearOnExitAnimationListener()',
          '    }',
        ].join('\n');

    const updated = CodeGenerator.mergeContents({
      src: withBuildImport,
      comment: '    //',
      tag: 'cineyra-android-splash-fix',
      offset: 0,
      anchor: /super\.onCreate\(null\)/,
      newSrc: snippet,
    });

    return {
      ...config,
      modResults: {
        ...modResults,
        contents: updated.contents,
      },
    };
  });
};
