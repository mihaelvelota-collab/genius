package app.genius;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.util.Log;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

/** Открывает сайт Genius в своём окне: вход, файлы, сохранение картинок и кнопка «Назад». */
public class MainActivity extends Activity {
    private static final String HOST = "genius-sqrt-chat.netlify.app";
    // основная страница на GitHub Pages; если её нет, открывается та же на Netlify
    private static final String HOME = "https://mihaelvelota-collab.github.io/genius/";
    private static final String SPARE = "https://" + HOST + "/";
    private static final int PICK = 1;
    private static final String OFFLINE = "<body style='margin:0;height:100vh;display:grid;place-content:center;justify-items:center;gap:20px;background:#000;color:#fff;font:18px sans-serif'>"
            + "<div>Нет связи с Genius. Проверьте интернет.</div><a href='" + HOME + "' style='background:#fff;color:#000;text-decoration:none;border-radius:24px;padding:12px 24px'>Попробовать ещё раз</a>";
    private WebView web;
    private ValueCallback<Uri[]> picking;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " GeniusApp/2");
        s.setMediaPlaybackRequiresUserGesture(true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (!r.isForMainFrame()) return false;
                if ("genius".equals(u.getScheme())) {
                    if (ours(v.getUrl())) command(u);
                    return true;
                }
                if (ours(u.toString())) return false;
                if ("https".equals(u.getScheme()) || "http".equals(u.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException ignored) { }
                }
                return true; // чужие ссылки открываются в браузере
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) v.loadDataWithBaseURL(null, OFFLINE, "text/html", "utf-8", null);
            }

            @Override
            public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) {
                if (r.isForMainFrame() && HOME.equals(r.getUrl().toString())) v.post(() -> v.loadUrl(SPARE));
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                Log.i("Genius", "page " + url + " " + v.getTitle());
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
                if (picking != null) picking.onReceiveValue(null);
                picking = done;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(i, PICK);
                } catch (ActivityNotFoundException e) {
                    picking = null;
                    return false;
                }
                return true;
            }
        });
        web.loadUrl(HOME);
    }

    private static boolean ours(String url) { return url != null && (url.startsWith(HOME) || url.startsWith(SPARE)); }

    /** Команды страницы: genius://save и genius://device. Вложенные приложения их отправить не могут, у них нет доступа к главному окну. */
    private void command(Uri u) {
        if ("save".equals(u.getHost())) save(u.getQueryParameter("id"), u.getQueryParameter("token"));
        if ("device".equals(u.getHost())) {
            String said = Device.run(this, String.valueOf(u.getQueryParameter("action")), String.valueOf(u.getQueryParameter("value")).trim());
            Log.i("Genius", "device " + u.getQueryParameter("action") + ": " + said);
            web.evaluateJavascript("window.geniusDone&&window.geniusDone(" + JSONObject.quote(said) + ")", null);
        }
    }

    private void save(String id, String token) {
        if (id == null || token == null || !id.matches("[0-9a-f-]{36}") || !token.matches("[0-9a-f.]{60,200}")) return;
        if (Build.VERSION.SDK_INT < 29 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, 2);
            Toast.makeText(this, "Разрешите доступ и нажмите «Сохранить» ещё раз", Toast.LENGTH_LONG).show();
            return;
        }
        DownloadManager.Request r = new DownloadManager.Request(Uri.parse(SPARE + "api/img/" + id)).setMimeType("image/jpeg").setTitle("Genius")
                .addRequestHeader("Authorization", "Bearer " + token)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "genius-" + System.currentTimeMillis() + ".jpg");
        ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r);
        Toast.makeText(this, "Сохраняю в «Загрузки»", Toast.LENGTH_SHORT).show();
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != PICK || picking == null) return;
        Uri[] files = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                files = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < files.length; i++) files[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) files = new Uri[]{data.getData()};
        }
        picking.onReceiveValue(files);
        picking = null;
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        web.evaluateJavascript("!!(window.geniusBack&&window.geniusBack())", closed -> { if (!"true".equals(closed)) moveTaskToBack(true); });
    }

    @Override
    protected void onPause() { super.onPause(); web.onPause(); }

    @Override
    protected void onResume() { super.onResume(); web.onResume(); }

    @Override
    protected void onDestroy() { web.destroy(); super.onDestroy(); }
}
