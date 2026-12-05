package com.evisruiz6.bolsillo;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://app.bolsillo.invalid";
    private static final int PICK_FILE = 1, SAVE_FILE = 2;
    private static final long MAX_APK = 100L * 1024 * 1024;
    private static final Set<String> FILES = new HashSet<>(Arrays.asList(
        "index.html", "manifest.webmanifest", "css/styles.css", "js/calc.js", "js/store.js",
        "js/emoji.js", "js/charts.js", "js/supabase-transport.js", "js/shared-auth.js", "js/shared-sync.js",
        "js/shared-realtime.js", "js/shared-workspace.js", "js/shared-commit.js", "js/app.js",
        "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png"
    ));
    private WebView web;
    private ValueCallback<Uri[]> chooser;
    private byte[] pendingSave;
    private String pendingSaveKind;
    private final AtomicBoolean checking = new AtomicBoolean();

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.addJavascriptInterface(new Bridge(), "BolsilloAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("https".equals(uri.getScheme()) && "bveopckwqaviheazaefw.supabase.co".equals(uri.getHost())
                    && uri.getPort() == -1 && uri.getUserInfo() == null && !request.isForMainFrame()
                    && uri.getPath() != null && (uri.getPath().startsWith("/rest/v1/") || uri.getPath().startsWith("/auth/v1/")))
                    return null;
                if (!"https".equals(uri.getScheme()) || !"app.bolsillo.invalid".equals(uri.getHost())
                    || uri.getPort() != -1 || uri.getQuery() != null) return denied();
                String path = uri.getPath();
                if (path == null || !path.startsWith("/")) return denied();
                String file = path.substring(1);
                if (!FILES.contains(file)) return denied();
                try {
                    String mime = file.endsWith(".html") ? "text/html" : file.endsWith(".js") ? "text/javascript"
                        : file.endsWith(".css") ? "text/css" : file.endsWith(".png") ? "image/png" : "application/manifest+json";
                    return new WebResourceResponse(mime, file.endsWith(".png") ? null : "UTF-8", getAssets().open("web/" + file));
                } catch (IOException e) { return denied(); }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onJsConfirm(WebView view, String url, String text, JsResult result) {
                new AlertDialog.Builder(MainActivity.this).setTitle("Confirmar").setMessage(text)
                    .setPositiveButton("Aceptar", (dialog, which) -> result.confirm())
                    .setNegativeButton("Cancelar", (dialog, which) -> result.cancel())
                    .setOnCancelListener(dialog -> result.cancel()).show();
                return true;
            }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                try { startActivityForResult(intent, PICK_FILE); }
                catch (ActivityNotFoundException e) {
                    chooser.onReceiveValue(null); chooser = null;
                    message("No hay una aplicación para elegir archivos.");
                }
                return true;
            }
        });
        setContentView(web);
        web.loadUrl(ORIGIN + "/index.html");
    }

    private WebResourceResponse denied() {
        return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden",
            java.util.Collections.emptyMap(), new java.io.ByteArrayInputStream(new byte[0]));
    }
    private void message(String text) {
        runOnUiThread(() -> Toast.makeText(this, text, Toast.LENGTH_LONG).show());
    }
    private void dialog(String title, String text) {
        runOnUiThread(() -> new AlertDialog.Builder(this).setTitle(title).setMessage(text)
            .setPositiveButton("Aceptar", null).show());
    }
    private final class Bridge {
        @JavascriptInterface public void checkForUpdates() {
            if (!checking.compareAndSet(false, true)) { message("Ya se está buscando una actualización."); return; }
            message("Buscando actualización en GitHub...");
            new Thread(() -> {
                boolean pending = false;
                try { pending = checkUpdate(); }
                catch (Exception e) { dialog("No se pudo actualizar", "No se pudo verificar la actualización: " + e.getMessage()); }
                finally { if (!pending) checking.set(false); }
            }).start();
        }
        @JavascriptInterface public void saveFile(String name, String text, String kind) {
            if (!("json".equals(kind) || "csv".equals(kind) || "draft".equals(kind))) { message("Tipo de archivo no permitido."); return; }
            byte[] data = text.getBytes(java.nio.charset.StandardCharsets.UTF_8);
            if (data.length > 20 * 1024 * 1024) { message("El archivo es demasiado grande para guardar."); return; }
            saveDocument(name, data, kind, "csv".equals(kind) ? "text/csv" : "application/json");
        }
        @JavascriptInterface public void saveReceipt(String name, String dataUrl) {
            if (dataUrl == null || !dataUrl.matches("^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$")) {
                message("El recibo no es una imagen válida."); return;
            }
            int comma = dataUrl.indexOf(',');
            try {
                byte[] data = android.util.Base64.decode(dataUrl.substring(comma + 1), android.util.Base64.DEFAULT);
                if (data.length > 150 * 1024) { message("El recibo es demasiado grande."); return; }
                saveDocument(name, data, "receipt", dataUrl.substring(5, dataUrl.indexOf(';')));
            } catch (IllegalArgumentException e) { message("No se pudo leer el recibo."); }
        }
        private void saveDocument(String name, byte[] data, String kind, String mime) {
            runOnUiThread(() -> {
                if (pendingSave != null) { message("Ya hay un archivo pendiente de guardar."); return; }
                pendingSave = data;
                pendingSaveKind = kind;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType(mime);
                intent.putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(intent, SAVE_FILE); }
                catch (ActivityNotFoundException e) {
                    pendingSave = null; pendingSaveKind = null;
                    message("No hay una aplicación para guardar archivos.");
                }
            });
        }
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_FILE && chooser != null) {
            chooser.onReceiveValue(result == RESULT_OK && data != null && data.getData() != null
                ? new Uri[] { data.getData() } : null);
            chooser = null;
        } else if (request == SAVE_FILE && pendingSave != null) {
            String kind = pendingSaveKind;
            try {
                if (result != RESULT_OK || data == null || data.getData() == null) {
                    message("Guardado cancelado.");
                } else {
                    try (java.io.OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                        if (out == null) throw new IOException("No se pudo abrir el archivo.");
                        out.write(pendingSave);
                    }
                    web.evaluateJavascript("window.bolsilloAndroidSaved(" + JSONObject.quote(kind) + ")", null);
                    message("Archivo guardado.");
                }
            } catch (IOException e) { dialog("No se pudo guardar", e.getMessage()); }
            finally { pendingSave = null; pendingSaveKind = null; }
        }
    }

    private static HttpURLConnection connect(URL url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(15000); c.setReadTimeout(30000);
        c.setRequestProperty("Accept", "application/vnd.github+json");
        c.setRequestProperty("User-Agent", "Bolsillo-Android");
        return c;
    }
    private static byte[] readLimited(InputStream in, long max) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[16384];
        long count = 0;
        for (int n; (n = in.read(buffer)) != -1;) {
            count += n;
            if (count > max) throw new IOException("El archivo supera el límite permitido.");
            out.write(buffer, 0, n);
        }
        return out.toByteArray();
    }
    private static boolean allowedDownload(URL url) {
        return "https".equals(url.getProtocol()) && url.getUserInfo() == null
            && (url.getPort() == -1 || url.getPort() == 443)
            && ("github.com".equalsIgnoreCase(url.getHost())
                || "release-assets.githubusercontent.com".equalsIgnoreCase(url.getHost())
                || "objects.githubusercontent.com".equalsIgnoreCase(url.getHost()));
    }
    private boolean checkUpdate() throws Exception {
        HttpURLConnection api = connect(new URL("https://api.github.com/repos/EvisRuiz6/Bolsillo/releases/latest"));
        JSONObject release;
        try {
            int status = api.getResponseCode();
            if (status == 404) { dialog("Actualización", "Todavía no hay una versión publicada en GitHub Releases."); return false; }
            if (status != 200) throw new IOException("GitHub respondió " + status + ".");
            try (InputStream in = api.getInputStream()) {
                release = new JSONObject(new String(readLimited(in, 1024 * 1024), java.nio.charset.StandardCharsets.UTF_8));
            }
        } finally { api.disconnect(); }
        JSONArray assets = release.getJSONArray("assets");
        JSONObject apk = null;
        for (int i = 0; i < assets.length(); i++) {
            JSONObject item = assets.getJSONObject(i);
            if ("bolsillo.apk".equals(item.optString("name"))) {
                if (apk != null) throw new IOException("La publicación contiene varios APK con el mismo nombre.");
                apk = item;
            }
        }
        if (apk == null) throw new IOException("La última publicación no contiene bolsillo.apk.");
        String digest = apk.optString("digest");
        if (!digest.matches("sha256:[0-9a-f]{64}")) throw new IOException("GitHub no proporciona una huella SHA-256 válida.");
        URL url = new URL(apk.getString("browser_download_url"));
        if (!allowedDownload(url) || !"github.com".equalsIgnoreCase(url.getHost()) || url.getQuery() != null
            || !url.getPath().matches("/EvisRuiz6/Bolsillo/releases/download/[A-Za-z0-9._-]+/bolsillo\\.apk")
            || url.getPath().contains("/../") || url.getPath().contains("/./"))
            throw new IOException("La dirección del APK no pertenece al repositorio autorizado.");
        File target = new File(getCacheDir(), "update-" + java.util.UUID.randomUUID() + ".apk");
        try {
            HttpURLConnection download = null;
            try {
                for (int redirects = 0; redirects < 6; redirects++) {
                    if (!allowedDownload(url)) throw new IOException("Redirección a un dominio no autorizado.");
                    download = connect(url);
                    int code = download.getResponseCode();
                    if (code >= 300 && code < 400) {
                        String location = download.getHeaderField("Location");
                        download.disconnect(); download = null;
                        if (location == null) throw new IOException("Redirección inválida.");
                        url = new URL(url, location);
                        continue;
                    }
                    if (code != 200) throw new IOException("Descarga rechazada: HTTP " + code + ".");
                    MessageDigest hash = MessageDigest.getInstance("SHA-256");
                    long total = 0;
                    try (InputStream in = download.getInputStream(); FileOutputStream out = new FileOutputStream(target)) {
                        byte[] buffer = new byte[16384];
                        for (int n; (n = in.read(buffer)) != -1;) {
                            total += n;
                            if (total > MAX_APK) throw new IOException("El APK supera el límite permitido.");
                            hash.update(buffer, 0, n); out.write(buffer, 0, n);
                        }
                    }
                    StringBuilder actual = new StringBuilder("sha256:");
                    for (byte b : hash.digest()) actual.append(String.format(java.util.Locale.ROOT, "%02x", b & 255));
                    if (!digest.equals(actual.toString())) throw new IOException("La huella del APK no coincide.");
                    return verifyAndOffer(target);
                }
                throw new IOException("Demasiadas redirecciones.");
            } finally { if (download != null) download.disconnect(); }
        } catch (Exception e) {
            target.delete();
            throw e;
        }
    }
    private boolean verifyAndOffer(File apk) throws Exception {
        PackageManager pm = getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo downloaded = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        PackageInfo installed = pm.getPackageInfo(getPackageName(), flags);
        if (downloaded == null || !getPackageName().equals(downloaded.packageName))
            throw new IOException("El APK no corresponde a Bolsillo.");
        Signature[] a = signatures(downloaded), b = signatures(installed);
        if (a == null || b == null || a.length != 1 || b.length != 1 || !a[0].equals(b[0]))
            throw new IOException("La firma del APK no coincide con la versión instalada.");
        long newCode = Build.VERSION.SDK_INT >= 28 ? downloaded.getLongVersionCode() : downloaded.versionCode;
        long oldCode = Build.VERSION.SDK_INT >= 28 ? installed.getLongVersionCode() : installed.versionCode;
        if (newCode <= oldCode) {
            if (!apk.delete()) throw new IOException("No se pudo borrar el APK descargado.");
            dialog("Actualización", "Ya tienes la versión más reciente disponible."); return false;
        }
        String version = downloaded.versionName == null ? Long.toString(newCode) : downloaded.versionName;
        runOnUiThread(() -> {
            AlertDialog confirmation = new AlertDialog.Builder(this).setTitle("Actualización disponible")
                .setMessage("Versión " + version + ". Se verificaron el paquete, la firma y la huella SHA-256. Android pedirá tu confirmación para instalarla.")
                .setNegativeButton("Cancelar", (d, w) -> message("Instalación cancelada."))
                .setPositiveButton("Instalar", (d, w) -> installUpdate(apk)).create();
            confirmation.setOnDismissListener(d -> checking.set(false));
            confirmation.show();
        });
        return true;
    }
    private static Signature[] signatures(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28
            ? (info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners()) : info.signatures;
    }
    private void installUpdate(File apk) {
        if (!getPackageManager().canRequestPackageInstalls()) {
            new AlertDialog.Builder(this).setTitle("Permiso de instalación")
                .setMessage("Android necesita que permitas instalar aplicaciones desde Bolsillo. Después vuelve a Ajustes y consulta la actualización otra vez.")
                .setNegativeButton("Cancelar", null)
                .setPositiveButton("Abrir ajustes", (d, w) -> {
                    try { startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()))); }
                    catch (ActivityNotFoundException e) { dialog("Permiso no disponible", "No se pudieron abrir los ajustes de instalación."); }
                }).show();
            return;
        }
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(Uri.parse("content://com.evisruiz6.bolsillo.update/" + apk.getName()), "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try { startActivity(intent); }
        catch (ActivityNotFoundException | SecurityException e) { dialog("No se pudo instalar", "Android no pudo abrir el instalador."); }
    }
    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
}
