import type { ExpoConfig } from "expo/config";
import { withMainApplication } from "expo/config-plugins";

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

const devLan = process.env.NEXAPAY_MOBILE_VARIANT === "dev-lan";
const config: ExpoConfig = {
  name: devLan ? "NexPay Dev" : "NexPay",
  slug: "nexapay-mobile",
  scheme: devLan ? "nexapay-dev" : "nexapay",
  version: "0.1.0",
  userInterfaceStyle: "light",
  android: {
    package: devLan ? "vn.nexapay.mobile.dev" : "vn.nexapay.mobile",
    allowBackup: false,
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
    apiOrigin: process.env.EXPO_PUBLIC_NEXAPAY_API_ORIGIN ?? "",
    checkoutOrigin: process.env.EXPO_PUBLIC_NEXAPAY_CHECKOUT_ORIGIN ?? "",
    devLan,
  },
};

export default withAndroidSingleAttemptPosts(config);
