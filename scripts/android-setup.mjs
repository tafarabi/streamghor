#!/usr/bin/env node
/**
 * Creates / updates the native Android project (phone + Android TV) from the web app.
 *   npm run build -w apps/web && node scripts/android-setup.mjs
 * Then: cd apps/web/android && ./gradlew assembleRelease   (or open in Android Studio)
 */
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const web = new URL('../apps/web/', import.meta.url).pathname;
const android = join(web, 'android');
const run = (cmd) => execSync(cmd, { cwd: web, stdio: 'inherit' });

if (!existsSync(android)) run('npx cap add android');
run('npx cap sync android');

// package path follows the Capacitor appId, so a rebrand needs no edit here
const appId = (readFileSync(join(web, 'capacitor.config.ts'), 'utf8').match(/appId:\s*['"]([^'"]+)['"]/) || [])[1];
if (!appId) throw new Error('appId not found in capacitor.config.ts');
const pkgDir = join(android, 'app/src/main/java', ...appId.split('.'));
mkdirSync(pkgDir, { recursive: true });
for (const f of ['ExternalPlayerPlugin.java', 'NativePlayerPlugin.java', 'DownloaderPlugin.java', 'DownloadService.java', 'PlayerUi.java', 'StreamGhorPlayerActivity.java', 'StreamGhorVlcActivity.java']) {
  const text = readFileSync(join(web, 'android-extras', f), 'utf8').replace(/^package .*;/m, `package ${appId};`);
  writeFileSync(join(pkgDir, f), text);
}
mkdirSync(join(android, 'app/src/main/res/drawable-xhdpi'), { recursive: true });
copyFileSync(join(web, 'android-extras/banner.png'), join(android, 'app/src/main/res/drawable-xhdpi/banner.png'));

// register the plugin
const main = join(pkgDir, 'MainActivity.java');
let src = readFileSync(main, 'utf8');
if (!src.includes('setMediaPlaybackRequiresUserGesture')) {
  src = src.replace(/public class MainActivity extends BridgeActivity \{[\s\S]*\}\s*$/, 'public class MainActivity extends BridgeActivity {}\n');
}
if (!src.includes('ExternalPlayerPlugin')) {
  src = src
    .replace(/(import android\.os\.Bundle;\n)?import com\.getcapacitor\.BridgeActivity;/, 'import android.os.Bundle;\nimport com.getcapacitor.BridgeActivity;')
    .replace(/public class MainActivity extends BridgeActivity \{\s*\}/, `public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ExternalPlayerPlugin.class);
        registerPlugin(NativePlayerPlugin.class);
        registerPlugin(DownloaderPlugin.class);
        super.onCreate(savedInstanceState);
        // intro sound + auto-play next video without an extra tap
        this.bridge.getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
    }
}`);
  writeFileSync(main, src);
}
if (!src.includes('NativePlayerPlugin')) writeFileSync(main, src.replace('registerPlugin(ExternalPlayerPlugin.class);', 'registerPlugin(ExternalPlayerPlugin.class);\n        registerPlugin(NativePlayerPlugin.class);'));
// a project made before downloads existed: add the download plugin too
src = readFileSync(main, 'utf8');
if (!src.includes('DownloaderPlugin')) writeFileSync(main, src.replace('registerPlugin(NativePlayerPlugin.class);', 'registerPlugin(NativePlayerPlugin.class);\n        registerPlugin(DownloaderPlugin.class);'));

// manifest: Android TV launcher, plain-http BDIX servers, microphone for voice search
const mf = join(android, 'app/src/main/AndroidManifest.xml');
let m = readFileSync(mf, 'utf8');
const add = (needle, text) => {
  if (!m.includes(text.trim().split('\n')[0].trim())) m = m.replace(needle, text + needle);
};
add('<application', `    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-feature android:name="android.software.leanback" android:required="false" />
    <uses-feature android:name="android.hardware.touchscreen" android:required="false" />
    <uses-feature android:name="android.hardware.microphone" android:required="false" />
    <queries><intent><action android:name="android.speech.RecognitionService" /></intent>
      <intent><action android:name="android.intent.action.VIEW" /><data android:mimeType="video/*" /></intent></queries>
`);
if (!m.includes('usesCleartextTraffic')) m = m.replace('<application', '<application\n        android:usesCleartextTraffic="true"\n        android:banner="@drawable/banner"');
if (!m.includes('LEANBACK_LAUNCHER'))
  m = m.replace('<category android:name="android.intent.category.LAUNCHER" />', '<category android:name="android.intent.category.LAUNCHER" />\n                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />');
if (!m.includes('StreamGhorPlayerActivity'))
  m = m.replace('        </activity>\n', `        </activity>
        <activity
            android:name=".StreamGhorPlayerActivity"
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|smallestScreenSize|screenLayout|uiMode|navigation"
            android:theme="@style/AppTheme.NoActionBar"
            android:screenOrientation="sensorLandscape"
            android:exported="false" />
`);
if (!m.includes('StreamGhorVlcActivity'))
  m = m.replace('        <activity\n            android:name=".StreamGhorPlayerActivity"', `        <activity
            android:name=".StreamGhorVlcActivity"
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|smallestScreenSize|screenLayout|uiMode|navigation"
            android:theme="@style/AppTheme.NoActionBar"
            android:screenOrientation="sensorLandscape"
            android:exported="false" />
        <activity
            android:name=".StreamGhorPlayerActivity"`);
// the background downloader: a foreground service with a notification, awake with the screen off
add('<application', `    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
`);
if (!m.includes('DownloadService'))
  m = m.replace('        <provider', `        <service
            android:name=".DownloadService"
            android:foregroundServiceType="dataSync"
            android:exported="false" />

        <provider`);
writeFileSync(mf, m);

// Media3 (ExoPlayer) for the built-in player: MKV, HEVC, multi-audio, embedded subtitles
const gradle = join(android, 'app/build.gradle');
let g = readFileSync(gradle, 'utf8');
if (!g.includes('media3'))
  g = g.replace("implementation project(':capacitor-android')", `implementation project(':capacitor-android')
    implementation "androidx.media3:media3-exoplayer:1.4.1"
    implementation "androidx.media3:media3-exoplayer-hls:1.4.1"
    implementation "androidx.media3:media3-ui:1.4.1"`);
// VLC engine (libVLC): plays MKV/HEVC/AVI/AC3/DTS and seeks in index-less files. Phones/TVs are ARM.
if (!g.includes('libvlc'))
  g = g.replace('implementation "androidx.media3:media3-ui:1.4.1"', `implementation "androidx.media3:media3-ui:1.4.1"
    implementation "org.videolan.android:libvlc-all:3.6.0"`);
if (!g.includes('abiFilters'))
  g = g.replace('testInstrumentationRunner', `ndk { abiFilters 'arm64-v8a', 'armeabi-v7a' }
        testInstrumentationRunner`);
writeFileSync(gradle, g);
console.log('✓ Android project ready (phone + Android TV) →', android);
