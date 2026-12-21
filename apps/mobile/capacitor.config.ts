export interface SkyraCapacitorConfig {
  readonly appId: string;
  readonly appName: string;
  readonly webDir: string;
  readonly backgroundColor: string;
  readonly android: {
    readonly allowMixedContent: boolean;
    readonly backgroundColor: string;
  };
  readonly ios: {
    readonly contentInset: "always" | "automatic" | "never";
    readonly backgroundColor: string;
  };
  readonly plugins: {
    readonly SplashScreen: {
      readonly backgroundColor: string;
      readonly showSpinner: boolean;
    };
    readonly FirebaseAuthentication: {
      readonly skipNativeAuth: boolean;
      readonly providers: readonly string[];
    };
  };
}

const config: SkyraCapacitorConfig = {
  appId: "app.skyra.planetarium",
  appName: "Skyra",
  webDir: "../web/dist",
  backgroundColor: "#050811",
  android: {
    allowMixedContent: false,
    backgroundColor: "#050811"
  },
  ios: {
    contentInset: "automatic",
    backgroundColor: "#050811"
  },
  plugins: {
    SplashScreen: {
      backgroundColor: "#050811",
      showSpinner: false
    },
    FirebaseAuthentication: {
      skipNativeAuth: true,
      providers: ["google.com"]
    }
  }
};

export default config;
