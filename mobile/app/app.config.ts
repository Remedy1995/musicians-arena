import type { ExpoConfig } from "expo/config";

const baseConfig = require("./app.json").expo as ExpoConfig;

function parseInteger(value: string | undefined, fallback: number) {
  const parsed = Number.parseInt(value || "", 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseBoolean(value: string | undefined, fallback: boolean) {
  if (value === undefined) return fallback;
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

export default (): ExpoConfig => {
  const figmaPublicUrl = process.env.FIGMA ? process.env.FIGMA_PUBLIC_URL : undefined;
  const appName = process.env.APP_DISPLAY_NAME || baseConfig.name || "Musician's Arena";
  const appSlug = process.env.APP_SLUG || baseConfig.slug || "musicians-arena";
  const appScheme = process.env.APP_SCHEME || baseConfig.scheme || "musiciansarena";
  const appVersion = process.env.APP_VERSION || baseConfig.version || "1.0.0";
  const iosBundleIdentifier = process.env.IOS_BUNDLE_IDENTIFIER || "com.remedy1995.musiciansarena";
  const iosBuildNumber = process.env.IOS_BUILD_NUMBER || "1";
  const androidPackage = process.env.ANDROID_PACKAGE || "com.remedy1995.musiciansarena";
  const androidVersionCode = parseInteger(process.env.ANDROID_VERSION_CODE, 1);
  const easProjectId = process.env.EAS_PROJECT_ID || "d87d4395-c737-433e-a7b5-00b37877b66b";
  const appVariant = process.env.APP_VARIANT || "development";
  const nativePushEnabled = parseBoolean(process.env.ENABLE_NATIVE_PUSH, appVariant !== "development");
  const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL || null;
  const wsBaseUrl = process.env.EXPO_PUBLIC_WS_BASE_URL || null;
  const usesPlainHttp = Boolean(apiBaseUrl?.startsWith("http://") || wsBaseUrl?.startsWith("ws://"));
  const allowInsecureHttp = parseBoolean(process.env.ALLOW_INSECURE_HTTP, usesPlainHttp);
  const androidConfig = {
    ...baseConfig.android,
    package: androidPackage,
    versionCode: androidVersionCode,
    usesCleartextTraffic: allowInsecureHttp,
    softwareKeyboardLayoutMode: "resize",
  } as NonNullable<ExpoConfig["android"]> & {
    usesCleartextTraffic?: boolean;
    softwareKeyboardLayoutMode?: "pan" | "resize";
  };

  return {
    ...baseConfig,
    name: appName,
    slug: appSlug,
    scheme: appScheme,
    version: appVersion,
    runtimeVersion: {
      policy: "appVersion",
    },
    ios: {
      ...baseConfig.ios,
      bundleIdentifier: iosBundleIdentifier,
      buildNumber: iosBuildNumber,
      infoPlist: {
        ...(baseConfig.ios?.infoPlist || {}),
        ...(appVariant === "development"
          ? {
              NSLocalNetworkUsageDescription:
                "Musician's Arena uses your local network to connect this development build to Metro on your Mac.",
            }
          : {}),
        ...(allowInsecureHttp
          ? {
              NSAppTransportSecurity: {
                NSAllowsArbitraryLoads: true,
              },
            }
          : {}),
      },
    },
    android: androidConfig,
    plugins: [
      ...(baseConfig.plugins || []),
      "expo-asset",
      "expo-video",
      "expo-audio",
      ...(nativePushEnabled ? ["expo-notifications"] : []),
      "./plugins/withIosPushCapability",
      ...(allowInsecureHttp ? ["./plugins/withAndroidCleartextTraffic"] : []),
    ],
    extra: {
      ...(baseConfig.extra || {}),
      ...(figmaPublicUrl
        ? {
            router: {
              ...(baseConfig.extra?.router || {}),
              origin: figmaPublicUrl,
            },
          }
        : {}),
      appVariant,
      apiBaseUrl,
      wsBaseUrl,
      allowInsecureHttp,
      nativePushEnabled,
      ...(easProjectId
        ? {
            eas: {
              projectId: easProjectId,
            },
          }
        : {}),
    },
  };
};
