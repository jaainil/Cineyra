const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

module.exports = function withAndroidBackup(config) {
  return withAndroidManifest(config, (config) => {
    const { manifest } = config.modResults;
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);

    // The compressor's Android audio dependency declares its own allowBackup value.
    manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    const overrides = new Set(application.$['tools:replace']?.split(/\s*,\s*/).filter(Boolean));
    overrides.add('android:allowBackup');
    application.$['tools:replace'] = [...overrides].join(',');
    return config;
  });
};
