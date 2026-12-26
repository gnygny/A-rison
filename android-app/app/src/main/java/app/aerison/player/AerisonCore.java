package app.aerison.player;

public final class AerisonCore {
    private static final boolean LOADED;

    static {
        boolean ok = false;
        try {
            System.loadLibrary("aerison_core");
            ok = true;
        } catch (UnsatisfiedLinkError ignored) {
            ok = false;
        }
        LOADED = ok;
    }

    private AerisonCore() {}

    public static native String nativeVersion();

    public static String safeVersion() {
        if (!LOADED) {
            return "web-fallback";
        }
        try {
            String ver = nativeVersion();
            return ver != null ? ver : "1.0.0";
        } catch (Throwable ignored) {
            return "1.0.0";
        }
    }
}
