package tr.ailem.mobile;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.net.http.SslError;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://ceydavatansever-sudo.github.io";
    private static final String APP_PATH = "/Aile/Ailem_8_1.html";
    private static final String PAGE = ORIGIN + APP_PATH;
    private static final int PICK = 10, MIC = 11, SAVE = 12, MAX = 16 * 1024 * 1024;
    private WebView web;
    private LinearLayout errorView;
    private ValueCallback<Uri[]> chooser;
    private PermissionRequest microphone;
    private String transferId, exportName, exportMime;
    private ByteArrayOutputStream transfer;
    private int totalEncoded, receivedEncoded;
    private byte[] exportBytes;
    private boolean useEarlyScript;
    private String downloadScript;

    static boolean trustedOrigin(Uri u) {
        return u != null && "https".equals(u.getScheme()) &&
            "ceydavatansever-sudo.github.io".equalsIgnoreCase(u.getHost()) &&
            (u.getPort() == -1 || u.getPort() == 443) && u.getUserInfo() == null;
    }
    static boolean trustedPage(Uri u) { return trustedOrigin(u) && APP_PATH.equals(u.getPath()); }
    private static Uri parse(String url) { return url == null ? null : Uri.parse(url); }
    private void toast(String t) { Toast.makeText(this,t,Toast.LENGTH_LONG).show(); }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(244,247,246));
        root.setFitsSystemWindows(Build.VERSION.SDK_INT < 30);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v,i) -> {
                android.graphics.Insets a = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(a.left,a.top,a.right,a.bottom);
                return i;
            });
        }
        web = new WebView(this);
        root.addView(web,new FrameLayout.LayoutParams(-1,-1));
        errorView = new LinearLayout(this); errorView.setOrientation(LinearLayout.VERTICAL);
        errorView.setGravity(Gravity.CENTER);errorView.setPadding(36,24,36,24);
        errorView.setBackgroundColor(Color.rgb(244,247,246));errorView.setVisibility(View.GONE);
        TextView title = new TextView(this);title.setText("Ailem'e bağlanılamadı");title.setTextSize(22);title.setTextColor(Color.rgb(20,55,47));
        TextView desc = new TextView(this);desc.setText("İnternet bağlantını kontrol edip tekrar dene.");desc.setPadding(0,16,0,16);desc.setGravity(Gravity.CENTER);
        Button retry = new Button(this);retry.setText("Tekrar dene");retry.setOnClickListener(v -> {errorView.setVisibility(View.GONE);web.loadUrl(PAGE);});
        errorView.addView(title);errorView.addView(desc);errorView.addView(retry);
        root.addView(errorView,new FrameLayout.LayoutParams(-1,-1));
        setContentView(root);

        WebView.setWebContentsDebuggingEnabled(false);
        WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false);s.setAllowUniversalAccessFromFileURLs(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setJavaScriptCanOpenWindowsAutomatically(false);s.setSupportMultipleWindows(true);
        s.setMediaPlaybackRequiresUserGesture(true);s.setSafeBrowsingEnabled(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);

        try (InputStream in=getAssets().open("download.js")) {
            ByteArrayOutputStream buf=new ByteArrayOutputStream();byte[] b=new byte[4096];int n;
            while ((n=in.read(b))!=-1) buf.write(b,0,n);
            downloadScript=buf.toString("UTF-8");
        } catch(Exception ignored) { downloadScript=null; }
        if(downloadScript!=null && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web,"ailemSave",Collections.singleton(ORIGIN),(wv,msg,origin,main,reply)->{
                if(main && trustedOrigin(origin) && trustedPage(parse(wv.getUrl()))) receiveExport(msg.getData());
            });
            if(WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                WebViewCompat.addDocumentStartJavaScript(web,downloadScript,Collections.singleton(ORIGIN));
                useEarlyScript=true;
            }
        }
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
                if(!request.isForMainFrame()) return true;
                Uri uri=request.getUrl();if(trustedPage(uri))return false;
                if(request.hasGesture()) openExternal(uri);return true;
            }
            @Override public void onPageFinished(WebView view,String url){
                if(trustedPage(parse(url))&&downloadScript!=null&&!useEarlyScript)view.evaluateJavascript(downloadScript,null);
            }
            @Override public void onReceivedError(WebView view,WebResourceRequest request,WebResourceError err){
                if(request.isForMainFrame())errorView.setVisibility(View.VISIBLE);
            }
            @Override public void onReceivedHttpError(WebView view,WebResourceRequest request,android.webkit.WebResourceResponse response){
                if(request.isForMainFrame())errorView.setVisibility(View.VISIBLE);
            }
            @Override public void onReceivedSslError(WebView view,SslErrorHandler handler,SslError error){
                handler.cancel();if(trustedPage(parse(error.getUrl())))errorView.setVisibility(View.VISIBLE);
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest r){
                runOnUiThread(()->{
                    if(!trustedOrigin(r.getOrigin()) || !trustedPage(parse(web.getUrl())) || r.getResources().length!=1 || !PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r.getResources()[0])){r.deny();return;}
                    if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED){r.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});return;}
                    if(microphone!=null){r.deny();return;}
                    microphone=r;requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},MIC);
                });
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest r){if(microphone==r) microphone=null;}
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> cb,FileChooserParams params){
                if(!trustedPage(parse(view.getUrl())))return false;
                if(chooser!=null)chooser.onReceiveValue(null);chooser=cb;
                try {startActivityForResult(params.createIntent(),PICK);return true;}
                catch(Exception e){chooser=null;cb.onReceiveValue(null);toast("Dosya seçici açılamadı.");return true;}
            }
            @Override public boolean onCreateWindow(WebView view,boolean dialog,boolean userGesture,Message msg){
                if(!userGesture||!trustedPage(parse(view.getUrl())))return false;
                WebView popup=new WebView(MainActivity.this);
                popup.getSettings().setJavaScriptEnabled(false);
                WebViewClient client=new WebViewClient(){
                    @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){if(r.isForMainFrame())openExternal(r.getUrl());w.destroy();return true;}
                };
                popup.setWebViewClient(client);((WebView.WebViewTransport)msg.obj).setWebView(popup);msg.sendToTarget();return true;
            }
        });
        web.loadUrl(PAGE);
    }
    private void openExternal(Uri u){
        if(u==null || !"https".equals(u.getScheme()) || u.getHost()==null || u.getUserInfo()!=null)return;
        try {startActivity(new Intent(Intent.ACTION_VIEW,u));} catch(ActivityNotFoundException e){toast("Bağlantıyı açacak uygulama bulunamadı.");}
    }
    private static String safeName(String n){
        n=n.replaceAll("[\\x00-\\x1F/\\\\:*?\"<>|]","_");
        n=n.trim();return n.isEmpty()||n.equals(".")||n.equals("..")?"Ailem-dosya":n.substring(0,Math.min(n.length(),100));
    }
    private void receiveExport(String raw){
        if(raw==null || raw.length()>90000)return;
        try {
            JSONObject obj=new JSONObject(raw);String kind=obj.optString("kind"),id=obj.optString("id");
            if(id.length()>100||id.isEmpty())return;
            if(kind.equals("start")){
                if(exportBytes!=null||transfer!=null){toast("Önce mevcut kaydetme işlemini bitir.");return;}
                int len=obj.optInt("length");if(len<1||len>((MAX+2)/3)*4)return;
                String mime=obj.optString("mime");
                if(!mime.matches("(?i)(application/json|application/octet-stream|image/[a-z0-9.+-]+|audio/[a-z0-9.+-]+|video/[a-z0-9.+-]+)"))return;
                transferId=id;totalEncoded=len;receivedEncoded=0;transfer=new ByteArrayOutputStream();exportName=safeName(obj.optString("name"));exportMime=mime;return;
            }
            if(transfer==null||!id.equals(transferId))return;
            if(kind.equals("part")){
                String b=obj.getString("base64");receivedEncoded+=b.length();
                if(b.length()>65536||receivedEncoded>totalEncoded)throw new IllegalArgumentException();
                byte[] parsed=Base64.decode(b,Base64.DEFAULT);if(transfer.size()+parsed.length>MAX)throw new IllegalArgumentException();transfer.write(parsed);return;
            }
            if(kind.equals("end")){
                if(receivedEncoded!=totalEncoded)throw new IllegalArgumentException();
                exportBytes=transfer.toByteArray();clearTransfer();
                Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType(exportMime);i.putExtra(Intent.EXTRA_TITLE,exportName);
                startActivityForResult(i,SAVE);
            }
        } catch(Exception e){clearTransfer();exportBytes=null;toast("Dosya kaydedilemedi.");}
    }
    private void clearTransfer(){transfer=null;transferId=null;totalEncoded=0;receivedEncoded=0;}
    @Override public void onRequestPermissionsResult(int code,String[] perm,int[] grants){
        super.onRequestPermissionsResult(code,perm,grants);
        if(code==MIC&&microphone!=null){PermissionRequest r=microphone;microphone=null;if(grants.length>0&&grants[0]==PackageManager.PERMISSION_GRANTED&&trustedPage(parse(web.getUrl())))r.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});else r.deny();}
    }
    @Override public void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code==PICK&&chooser!=null){ValueCallback<Uri[]> cb=chooser;chooser=null;cb.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result,data));}
        if(code==SAVE){byte[] bytes=exportBytes;exportBytes=null;if(result==RESULT_OK&&data!=null&&bytes!=null){
            Uri dest=data.getData();new Thread(()->{try(OutputStream o=getContentResolver().openOutputStream(dest)){if(o==null)throw new IllegalStateException();o.write(bytes);runOnUiThread(()->toast("Dosya kaydedildi."));}catch(Exception e){runOnUiThread(()->toast("Dosya kaydedilemedi."));}finally{java.util.Arrays.fill(bytes,(byte)0);}}).start();
        }else if(bytes!=null)java.util.Arrays.fill(bytes,(byte)0);}
    }
    @Override public void onBackPressed(){if(web!=null&&web.canGoBack())web.goBack();else super.onBackPressed();}
    @Override public void onDestroy(){if(chooser!=null)chooser.onReceiveValue(null);if(microphone!=null)microphone.deny();clearTransfer();if(exportBytes!=null)java.util.Arrays.fill(exportBytes,(byte)0);if(web!=null)web.destroy();super.onDestroy();}
}
