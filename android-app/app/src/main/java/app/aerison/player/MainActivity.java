package app.aerison.player;

import android.annotation.SuppressLint;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.WindowCompat;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;

import java.util.ArrayList;
import java.util.List;

public class MainActivity extends AppCompatActivity {
    private static final String START_URL =
            "https://appassets.androidplatform.net/index.html";

    private WebView webView;
    private ValueCallback<Uri[]> fileChooserCallback;

    private final ActivityResultLauncher<Intent> filePickerLauncher =
            registerForActivityResult(
                    new ActivityResultContracts.StartActivityForResult(),
                    result -> {
                        if (fileChooserCallback == null) {
                            return;
                        }
                        Uri[] uris = null;
                        if (result.getResultCode() == RESULT_OK && result.getData() != null) {
                            Intent data = result.getData();
                            ClipData clipData = data.getClipData();
                            if (clipData != null && clipData.getItemCount() > 0) {
                                List<Uri> picked = new ArrayList<>();
                                for (int i = 0; i < clipData.getItemCount(); i++) {
                                    Uri u = clipData.getItemAt(i).getUri();
                                    if (u != null) {
                                        persistDocumentReadPermission(u, data.getFlags());
                                        picked.add(u);
                                    }
                                }
                                uris = picked.toArray(new Uri[0]);
                            } else if (data.getData() != null) {
                                Uri u = data.getData();
                                persistDocumentReadPermission(u, data.getFlags());
                                uris = new Uri[] { u };
                            }
                        }
                        fileChooserCallback.onReceiveValue(uris);
                        fileChooserCallback = null;
                    }
            );

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        getWindow().setStatusBarColor(Color.parseColor("#0B0D11"));
        getWindow().setNavigationBarColor(Color.parseColor("#0B0D11"));

        final String coreVersion = AerisonCore.safeVersion();

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0B0D11"));
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);

        webView.addJavascriptInterface(new AndroidUpdateBridge(), "AndroidBridge");

        final WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView.setWebViewClient(new WebViewClientCompat() {
            @Override
            public WebResourceResponse shouldInterceptRequest(
                    @NonNull WebView view,
                    @NonNull WebResourceRequest request
            ) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                String downloadPath = resolveAndroidDownloadPath();
                view.evaluateJavascript(
                        "window.__AERISON_ANDROID_CORE__ = " + quoteJs(coreVersion) + ";"
                                + "window.__AERISON_ANDROID_DOWNLOAD_PATH__ = " + quoteJs(downloadPath) + ";"
                                + "window.dispatchEvent(new CustomEvent('aerison-android-ready', { detail: { downloadPath: "
                                + quoteJs(downloadPath) + " } }));",
                        null
                );
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView webView,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams
            ) {
                if (fileChooserCallback != null) {
                    fileChooserCallback.onReceiveValue(null);
                }
                fileChooserCallback = filePathCallback;

                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                intent.addFlags(
                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                );
                try {
                    filePickerLauncher.launch(intent);
                    return true;
                } catch (Exception e) {
                    fileChooserCallback = null;
                    return false;
                }
            }
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                } else {
                    moveTaskToBack(true);
                }
            }
        });

        webView.loadUrl(START_URL);
    }

    private void persistDocumentReadPermission(Uri uri, int intentFlags) {
        if (uri == null || !"content".equalsIgnoreCase(uri.getScheme())) {
            return;
        }
        try {
            int takeFlags = intentFlags & Intent.FLAG_GRANT_READ_URI_PERMISSION;
            if (takeFlags == 0) {
                takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION;
            }
            getContentResolver().takePersistableUriPermission(uri, takeFlags);
        } catch (Throwable ignored) {
            // Some document providers (e.g. transient pickers) do not support persistable grants
        }
    }

    private static String resolveAndroidDownloadPath() {
        try {
            java.io.File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            if (dir != null && dir.getAbsolutePath() != null && !dir.getAbsolutePath().isEmpty()) {
                return dir.getAbsolutePath();
            }
        } catch (Throwable ignored) {
            // Fall back to canonical Android public Download directory path
        }
        return "/storage/emulated/0/Download";
    }

    private static String quoteJs(String raw) {
        if (raw == null) {
            return "\"\"";
        }
        String escaped = raw.replace("\\", "\\\\").replace("\"", "\\\"");
        return "\"" + escaped + "\"";
    }

    private static boolean isAllowedGitHubUpgradeUrl(Uri uri) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())) {
            return false;
        }
        String host = uri.getHost();
        if (host == null) {
            return false;
        }
        String lowerHost = host.toLowerCase();
        return "github.com".equals(lowerHost)
                || "objects.githubusercontent.com".equals(lowerHost)
                || "release-assets.githubusercontent.com".equals(lowerHost)
                || "codeload.github.com".equals(lowerHost);
    }

    private final class AndroidUpdateBridge {
        @JavascriptInterface
        public void installUpdate(final String rawUrl) {
            if (rawUrl == null || rawUrl.trim().isEmpty()) {
                return;
            }
            final Uri uri = Uri.parse(rawUrl.trim());
            if (!isAllowedGitHubUpgradeUrl(uri)) {
                return;
            }
            runOnUiThread(() -> {
                String path = uri.getPath() != null ? uri.getPath().toLowerCase() : "";
                if (path.endsWith(".apk")) {
                    try {
                        DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                        if (dm != null) {
                            String filename = uri.getLastPathSegment();
                            if (filename == null || filename.isEmpty()) {
                                filename = "aerison-latest.apk";
                            }
                            DownloadManager.Request req = new DownloadManager.Request(uri);
                            req.setTitle("Aérison Update");
                            req.setDescription("Downloading latest release (" + filename + ")");
                            req.setMimeType("application/vnd.android.package-archive");
                            req.setNotificationVisibility(
                                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                            );
                            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename);
                            dm.enqueue(req);
                            return;
                        }
                    } catch (Throwable ignored) {
                        // Fall through to ACTION_VIEW if DownloadManager unavailable
                    }
                }
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                    startActivity(intent);
                } catch (Throwable ignored) {
                    // Ignore if no browser handler exists
                }
            });
        }
    }

    @Override
    protected void onDestroy() {
        if (fileChooserCallback != null) {
            fileChooserCallback.onReceiveValue(null);
            fileChooserCallback = null;
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
