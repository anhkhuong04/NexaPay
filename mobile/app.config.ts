import type { ExpoConfig } from "expo/config";
import { withAppBuildGradle, withMainApplication } from "expo/config-plugins";

const withAndroidSingleAttemptPosts = (config: ExpoConfig) =>
  withMainApplication(config, (nativeConfig) => {
    const application = nativeConfig.modResults;
    const factory = "OkHttpClientProvider.setOkHttpClientFactory";
    if (application.contents.includes(factory)) return nativeConfig;
    const loadReactNative = "    loadReactNative(this)";
    if (
      application.language !== "kt" ||
      !application.contents.includes(loadReactNative)
    ) {
      throw new Error(
        "Could not configure single-attempt requests in Android MainApplication.",
      );
    }
    application.contents = application.contents
      .replace(
        "import android.app.Application",
        `import android.app.Application
import com.facebook.react.modules.network.OkHttpClientProvider
import okhttp3.RequestBody
import okio.BufferedSink`,
      )
      .replace(
        loadReactNative,
        `    // Money commands and refresh rotation are single-attempt at the transport layer.
    OkHttpClientProvider.setOkHttpClientFactory {
      OkHttpClientProvider.createClientBuilder(applicationContext)
        .followRedirects(false)
        .addInterceptor { chain ->
          val request = chain.request()
          val body = request.body
          if (request.method == "POST" && body != null) {
            val singleAttempt = object : RequestBody() {
              override fun contentType() = body.contentType()
              override fun contentLength() = body.contentLength()
              override fun writeTo(sink: BufferedSink) = body.writeTo(sink)
              override fun isOneShot() = true
            }
            chain.proceed(request.newBuilder().post(singleAttempt).build())
          } else {
            chain.proceed(request)
          }
        }
        .build()
    }
${loadReactNative}`,
      );
    return nativeConfig;
  });

const variant = process.env.NEXAPAY_MOBILE_VARIANT;
const devLan = variant === "dev-lan";
const explicitRelease = variant === "release";
const apiOrigin = process.env.EXPO_PUBLIC_NEXAPAY_API_ORIGIN ?? "";
const checkoutOrigin = process.env.EXPO_PUBLIC_NEXAPAY_CHECKOUT_ORIGIN ?? "";

function releaseOrigin(value: string, label: string) {
  const url = URL.parse(value);
  if (
    !url ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    url.port
  ) {
    throw new Error(`${label} must be an HTTPS origin without a custom port.`);
  }
  return url;
}

if (explicitRelease) releaseOrigin(apiOrigin, "API origin");
const checkoutHost = explicitRelease
  ? releaseOrigin(checkoutOrigin, "Checkout origin").hostname
  : undefined;

const withUnsignedAndroidRelease = (config: ExpoConfig) =>
  withAppBuildGradle(config, (nativeConfig) => {
    const gradle = nativeConfig.modResults;
    const marker = "// NexPay: sign the release APK separately with apksigner.";
    if (gradle.contents.includes(marker)) return nativeConfig;
    const debugReleaseSigning =
      /( {8}release \{[\s\S]*?\n {12})signingConfig signingConfigs\.debug(?=\r?\n)/;
    if (
      gradle.language !== "groovy" ||
      !debugReleaseSigning.test(gradle.contents)
    ) {
      throw new Error(
        "Could not remove the default debug signer from Android release.",
      );
    }
    gradle.contents = gradle.contents.replace(
      debugReleaseSigning,
      `$1${marker}`,
    );
    return nativeConfig;
  });
const config: ExpoConfig = {
  name: devLan ? "NexPay Dev" : "NexPay",
  slug: "nexapay-mobile",
  scheme: devLan ? "nexapay-dev" : "nexapay",
  version: "0.1.0",
  userInterfaceStyle: "light",
  android: {
    package: devLan ? "vn.nexapay.mobile.dev" : "vn.nexapay.mobile",
    allowBackup: false,
    ...(checkoutHost && {
      intentFilters: [
        {
          action: "VIEW",
          autoVerify: true,
          data: [{ scheme: "https", host: checkoutHost, pathPrefix: "/pay/" }],
          category: ["BROWSABLE", "DEFAULT"],
        },
      ],
    }),
  },
  ios: {
    bundleIdentifier: devLan ? "vn.nexapay.mobile.dev" : "vn.nexapay.mobile",
  },
  plugins: [
    "expo-router",
    "expo-font",
    "expo-secure-store",
    "expo-local-authentication",
    [
      "expo-camera",
      {
        cameraPermission: "Allow NexPay to scan payment QR codes.",
        recordAudioAndroid: false,
      },
    ],
    ["expo-build-properties", { android: { usesCleartextTraffic: devLan } }],
  ],
  extra: {
    apiOrigin,
    checkoutOrigin,
    devLan,
  },
};

const androidConfig = withAndroidSingleAttemptPosts(config);
export default devLan
  ? androidConfig
  : withUnsignedAndroidRelease(androidConfig);
