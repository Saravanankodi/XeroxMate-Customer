import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.desflyer.xeroxmate",
  appName: "XeroxMate",
  // The app loads the live site in the WebView (see server.url below),
  // so webDir only needs to exist for `npx cap sync` to copy assets.
  webDir: "public",
  backgroundColor: "#ffffff",
  server: {
    url: "https://www.xeroxmate.store/",
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    backgroundColor: "#ffffff",
    loggingBehavior: "debug",
  },
};

export default config;
