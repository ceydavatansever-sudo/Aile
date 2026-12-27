package tr.ailem.mobile;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.os.Build;
import android.os.Message;
import android.view.View;
import android.view.WindowInsets;
import android.view.inputmethod.EditorInfo;
import android.webkit.*;
import android.widget.*;
import java.util.ArrayList;

/** Deliberately separate Android process AND WebView data directory.
 * No Ailem JavaScript bridge, family cookies, password autofill, or media permissions.
 */
public final class BrowserActivity extends Activity {
    private static boolean profileSet;
    private static final String HOME="https://www.google.com/";
    private final ArrayList<WebView> tabs=new ArrayList<>();
    private final ArrayList<String> titles=new ArrayList<>();
    private FrameLayout viewport;
    private LinearLayout tabBar;
    private EditText address;
    private TextView status;
    private Button back, forward, add, close;
    private int selected=-1;
    private static boolean allowed(String value){
        try {Uri u=Uri.parse(value);return "https".equalsIgnoreCase(u.getScheme())&&u.getHost()!=null&&u.getUserInfo()==null
           &&!"ceydavatansever-sudo.github.io".equalsIgnoreCase(u.getHost());}catch(Exception e){return false;}
    }
    private static String resolve(String s){
        s=s.trim();if(s.isEmpty()||s.length()>2048||s.chars().anyMatch(Character::isISOControl))return null;
        if(s.contains("://"))return allowed(s)?s:null;
        String l=s.toLowerCase(java.util.Locale.ROOT);
        if(l.startsWith("javascript:")||l.startsWith("data:")||l.startsWith("file:")||l.startsWith("intent:")||l.startsWith("about:")||l.startsWith("//"))return null;
        if(!s.matches(".*\\s.*")&&s.contains(".")){String u="https://"+s;return allowed(u)?u:null;}
        return HOME+"search?q="+Uri.encode(s);
    }
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        if(Build.VERSION.SDK_INT<28){finish();return;}
        try{if(!profileSet){WebView.setDataDirectorySuffix("ailem_browser");profileSet=true;}}catch(Exception e){Toast.makeText(this,"Ayrı tarayıcı profili açılamadı.",Toast.LENGTH_LONG).show();finish();return;}
        WebView.setWebContentsDebuggingEnabled(false);
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(Color.rgb(228,240,236));
        if(Build.VERSION.SDK_INT>=30){getWindow().setDecorFitsSystemWindows(false);root.setOnApplyWindowInsetsListener((v,i)->{android.graphics.Insets a=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());v.setPadding(a.left,a.top,a.right,a.bottom);return i;});}else root.setFitsSystemWindows(true);
        LinearLayout top=new LinearLayout(this);top.setGravity(android.view.Gravity.CENTER_VERTICAL);
        Button done=button("‹ Ailem",()->finish());top.addView(done);
        TextView title=new TextView(this);title.setText("Ailem Browser");title.setTextSize(19);title.setTextColor(Color.rgb(16,75,62));top.addView(title,new LinearLayout.LayoutParams(0,-2,1));
        add=button("+",()->newTab(HOME));add.setContentDescription("Yeni sekme");top.addView(add);
        close=button("×",()->closeTab());close.setContentDescription("Sekmeyi kapat");top.addView(close);root.addView(top);
        HorizontalScrollView scroll=new HorizontalScrollView(this);tabBar=new LinearLayout(this);scroll.addView(tabBar);root.addView(scroll);
        LinearLayout bar=new LinearLayout(this);
        back=button("‹",()->{WebView w=current();if(w!=null&&w.canGoBack())w.goBack();});back.setContentDescription("Geri");
        forward=button("›",()->{WebView w=current();if(w!=null&&w.canGoForward())w.goForward();});forward.setContentDescription("İleri");
        Button reload=button("⟳",()->{if(current()!=null)current().reload();});reload.setContentDescription("Yenile");
        bar.addView(back);bar.addView(forward);bar.addView(reload);
        address=new EditText(this);address.setSingleLine(true);address.setTextSize(14);address.setHint("Adres veya arama");address.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);address.setImeOptions(EditorInfo.IME_ACTION_GO);
        address.setOnEditorActionListener((v,action,event)->{if(action==EditorInfo.IME_ACTION_GO){navigate();return true;}return false;});bar.addView(address,new LinearLayout.LayoutParams(0,-2,1));bar.addView(button("Git",()->navigate()));root.addView(bar);
        status=new TextView(this);status.setTextSize(12);status.setPadding(12,3,12,5);root.addView(status);
        viewport=new FrameLayout(this);root.addView(viewport,new LinearLayout.LayoutParams(-1,0,1));setContentView(root);newTab(HOME);
    }
    private Button button(String text,Runnable action){Button b=new Button(this);b.setAllCaps(false);b.setText(text);b.setMinWidth(0);b.setMinimumWidth(0);b.setPadding(12,0,12,0);b.setOnClickListener(v->action.run());return b;}
    private WebView current(){return selected>=0&&selected<tabs.size()?tabs.get(selected):null;}
    private void navigate(){String u=resolve(address.getText().toString());if(u==null){status.setText("Yalnızca HTTPS adresleri veya arama sözcükleri.");return;}if(current()!=null){current().loadUrl(u);address.clearFocus();((android.view.inputmethod.InputMethodManager)getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(address.getWindowToken(),0);}}
    private WebView createTab(){
        if(tabs.size()>=6){status.setText("En fazla 6 sekme açık olabilir.");return null;}
        WebView w=new WebView(this);WebSettings s=w.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setAllowFileAccessFromFileURLs(false);s.setAllowUniversalAccessFromFileURLs(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setSafeBrowsingEnabled(true);s.setSupportMultipleWindows(true);s.setJavaScriptCanOpenWindowsAutomatically(false);s.setMediaPlaybackRequiresUserGesture(true);w.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        CookieManager.getInstance().setAcceptCookie(true);CookieManager.getInstance().setAcceptThirdPartyCookies(w,false);
        w.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){boolean block=!allowed(request.getUrl().toString());if(block&&request.isForMainFrame())status.setText("Bu adres güvenlik nedeniyle açılmadı.");return block;}
            @Override public void onReceivedSslError(WebView view,SslErrorHandler h,SslError error){h.cancel();status.setText("Güvenli bağlantı kurulamadı.");}
            @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap icon){if(view==current()){address.setText(url);status.setText("Yükleniyor…");}}
            @Override public void onPageFinished(WebView view,String url){if(view==current()){refresh();status.setText("Sayfa hazır");}}
            @Override public void onReceivedError(WebView view,WebResourceRequest r,WebResourceError e){if(r.isForMainFrame()&&view==current())status.setText("Sayfa yüklenemedi.");}
            @Override public void onSafeBrowsingHit(WebView view,WebResourceRequest r,int threat,SafeBrowsingResponse response){response.backToSafety(true);status.setText("Güvenli olmayan sayfa engellendi.");}
        });
        w.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest r){r.deny();}
            @Override public void onReceivedTitle(WebView view,String title){int i=tabs.indexOf(view);if(i>=0){titles.set(i,title==null||title.isEmpty()?"Yeni sekme":title);renderTabs();}}
            @Override public boolean onCreateWindow(WebView view,boolean dialog,boolean gesture,Message msg){if(!gesture)return false;WebView child=createTab();if(child==null)return false;((WebView.WebViewTransport)msg.obj).setWebView(child);msg.sendToTarget();return true;}
        });
        w.setDownloadListener((url,ua,disposition,mime,length)->status.setText("Bu Android pilotunda dosya indirme kapalı."));
        tabs.add(w);titles.add("Yeni sekme");select(tabs.size()-1);return w;
    }
    private void newTab(String url){WebView w=createTab();if(w!=null&&allowed(url))w.loadUrl(url);}
    private void select(int index){if(index<0||index>=tabs.size())return;viewport.removeAllViews();selected=index;viewport.addView(current(),new FrameLayout.LayoutParams(-1,-1));refresh();renderTabs();}
    private void refresh(){WebView w=current();if(w==null)return;address.setText(w.getUrl()==null?"":w.getUrl());back.setEnabled(w.canGoBack());forward.setEnabled(w.canGoForward());add.setEnabled(tabs.size()<6);}
    private void renderTabs(){tabBar.removeAllViews();for(int i=0;i<titles.size();i++){final int index=i;String t=titles.get(i);if(t.length()>20)t=t.substring(0,20)+"…";Button b=button(t,()->select(index));b.setSelected(i==selected);if(i==selected)b.setTextColor(Color.rgb(13,120,90));tabBar.addView(b);}}
    private void closeTab(){if(current()==null)return;WebView old=current();viewport.removeAllViews();tabs.remove(selected);titles.remove(selected);old.destroy();if(tabs.isEmpty()){selected=-1;newTab(HOME);}else select(Math.max(0,selected-1));}
    @Override public void onBackPressed(){if(current()!=null&&current().canGoBack())current().goBack();else finish();}
    @Override public void onDestroy(){if(viewport!=null)viewport.removeAllViews();for(WebView w:tabs)w.destroy();tabs.clear();super.onDestroy();}
}
