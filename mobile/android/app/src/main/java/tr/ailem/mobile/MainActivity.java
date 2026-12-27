package tr.ailem.mobile;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.app.KeyguardManager;
import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.text.InputFilter;
import android.text.InputType;
import android.widget.EditText;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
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
    private static final String APP_PATH = "/Aile/Ailem_8_3.html";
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
    private static final int PASSWORD_AUTH = 13;
    private static final String KEY_ALIAS = "ailem-family-password-v1";
    private static final String PASSWORD_PREFS = "ailem-private-password";
    private String pendingPassword;
    private boolean pendingFill;
    // The native password vault never reads a page password. The only insertion
    // target is the original family login form, not recovery or invitation fields.
    private static final String FIND_LOGIN = """
        if(window.top!==window||location.origin!=='https://ceydavatansever-sudo.github.io'||
          location.pathname!=='/Aile/Ailem_8_3.html')return false;
        const p=document.querySelector('form.login input[autocomplete="current-password"][placeholder="Aile şifreni yaz"]');
        if(!p||!p.form||p.form.querySelector('h2')?.textContent!=='Aile şifresini gir')return false;
        """;
    private String loginCheck(String action){return "(()=>{"+FIND_LOGIN+action+"})()";}
    private boolean onAilemPage(){return web!=null&&trustedPage(parse(web.getUrl()));}
    private void requireLogin(Runnable action){
        if(!onAilemPage()){toast("Önce aile giriş ekranını aç.");return;}
        web.evaluateJavascript(loginCheck("return true;"),r->{
            if("true".equals(r)&&onAilemPage()&&!isFinishing())action.run();
            else toast("Önce aile şifresi ekranını aç.");
        });
    }
    private void fillPassword(String value){
        if(!onAilemPage())return;
        web.evaluateJavascript(loginCheck("p.value="+JSONObject.quote(value)+";p.dispatchEvent(new Event('input',{bubbles:true}));return true;"),r->{
            if(!"true".equals(r))toast("Aile giriş ekranını açıp tekrar dene.");
        });
    }
    private void passwordMenu(){
        if(pendingPassword!=null||pendingFill)return;
        new AlertDialog.Builder(this).setTitle("Şifreler")
            .setItems(new String[]{"Kayıtlı şifreyi doldur","Şifreyi kaydet ve doldur","Kaydedilen şifreyi unut"},(d,i)->{
                if(i==0)requireLogin(()->authenticatePassword(null,true));
                else if(i==1)requireLogin(this::askPassword);
                else new AlertDialog.Builder(this).setTitle("Şifre unutulsun mu?")
                    .setMessage("Yalnızca bu uygulamada kayıtlı şifre silinir. Aile kasası ve mesajlar silinmez.")
                    .setNegativeButton("İptal",null).setPositiveButton("Unut",(x,y)->forgetPassword()).show();
            }).setNegativeButton("Kapat",null).show();
    }
    private void askPassword(){
        EditText input=new EditText(this); input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);
        input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(128)});
        input.setHint("Ortak aile şifresi");
        input.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        LinearLayout layout=new LinearLayout(this); layout.setPadding(32,12,32,4); layout.addView(input,new LinearLayout.LayoutParams(-1,-2));
        new AlertDialog.Builder(this).setTitle("Bu cihazda şifreyi hatırla")
          .setMessage("Sadece kendine ait güvendiğin cihazda kaydet. Şifre cihaz kilidiyle korunur; başkalarıyla paylaşılmaz.")
          .setView(layout).setNegativeButton("İptal",null)
          .setPositiveButton("Kaydet ve doldur",(d,i)->{
              String value=input.getText().toString();input.setText("");
              if(value.isEmpty()){toast("Aile şifresini yaz.");return;}
              authenticatePassword(value,false);
          }).show();
    }
    private android.content.SharedPreferences passwordPrefs(){return getSharedPreferences(PASSWORD_PREFS,Context.MODE_PRIVATE);}
    private void authenticatePassword(String value,boolean fill){
        if(!onAilemPage()||pendingPassword!=null||pendingFill)return;
        if(fill&&!passwordPrefs().contains("encrypted")){toast("Henüz şifre kaydedilmedi.");return;}
        KeyguardManager km=(KeyguardManager)getSystemService(KEYGUARD_SERVICE);
        if(km==null||!km.isDeviceSecure()){toast("Önce telefonuna ekran kilidi ekle.");return;}
        Intent intent=km.createConfirmDeviceCredentialIntent("Ailem – Şifreler","Cihaz kilidini doğrula.");
        if(intent==null){toast("Cihaz kilidi doğrulanamadı.");return;}
        pendingPassword=value;pendingFill=fill;
        try{startActivityForResult(intent,PASSWORD_AUTH);}
        catch(Exception e){pendingPassword=null;pendingFill=false;toast("Cihaz kilidi doğrulanamadı.");}
    }
    private SecretKey passwordKey(boolean create) throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        if(ks.containsAlias(KEY_ALIAS))return (SecretKey)ks.getKey(KEY_ALIAS,null);
        if(!create)throw new IllegalStateException("Password key unavailable");
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        KeyGenParameterSpec.Builder spec=new KeyGenParameterSpec.Builder(KEY_ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
          .setKeySize(256).setUserAuthenticationRequired(true);
        if(Build.VERSION.SDK_INT>=30)spec.setUserAuthenticationParameters(30,KeyProperties.AUTH_DEVICE_CREDENTIAL|KeyProperties.AUTH_BIOMETRIC_STRONG);
        else spec.setUserAuthenticationValidityDurationSeconds(30);
        generator.init(spec.build());return generator.generateKey();
    }
    private void savePassword(String value) throws Exception{
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,passwordKey(true));
        byte[] clear=value.getBytes(StandardCharsets.UTF_8);
        try{
            String enc=Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+":"+Base64.encodeToString(cipher.doFinal(clear),Base64.NO_WRAP);
            if(!passwordPrefs().edit().putString("encrypted",enc).commit())throw new IllegalStateException("Write failed");
        }finally{java.util.Arrays.fill(clear,(byte)0);}
    }
    private String readPassword() throws Exception{
        String entry=passwordPrefs().getString("encrypted","");
        String[] parts=entry.split(":",-1);if(parts.length!=2)throw new IllegalStateException("Invalid record");
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,passwordKey(false),new GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)));
        byte[] clear=cipher.doFinal(Base64.decode(parts[1],Base64.NO_WRAP));
        try{return new String(clear,StandardCharsets.UTF_8);}finally{java.util.Arrays.fill(clear,(byte)0);}
    }
    private void forgetPassword(){
        try{
            KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);ks.deleteEntry(KEY_ALIAS);
            if(!passwordPrefs().edit().remove("encrypted").commit())throw new IllegalStateException("Write failed");
            toast("Kaydedilen şifre unutuldu.");
        }catch(Exception e){toast("Şifre silinemedi. Tekrar dene.");}
    }
    private void passwordAuthResult(int result){
        String value=pendingPassword;boolean fill=pendingFill;pendingPassword=null;pendingFill=false;
        if(result!=RESULT_OK||(!fill&&value==null)||!onAilemPage())return;
        // Recheck the exact password screen after returning from device authentication.
        requireLogin(()->{
            try{
                if(fill)fillPassword(readPassword());
                else{savePassword(value);fillPassword(value);toast("Şifre bu cihazda kaydedildi.");}
            }catch(Exception e){toast("Şifre işlemi tamamlanamadı. Cihaz kilidini kontrol et veya kayıtlı şifreyi unutup tekrar kaydet.");}
        });
    }

    static boolean trustedOrigin(Uri u) {
        return u != null && "https".equals(u.getScheme()) &&
            "ceydavatansever-sudo.github.io".equalsIgnoreCase(u.getHost()) &&
            (u.getPort() == -1 || u.getPort() == 443) && u.getUserInfo() == null;
    }
    private static final String NATIVE_VERSION="(()=>{if(window.top===window&&location.origin==='https://ceydavatansever-sudo.github.io'&&location.pathname==='/Aile/Ailem_8_3.html')window.__ailemNative={platform:'android',version:'8.9.1',browser:1};})()";
    private static boolean browserCommand(Uri u){return u!=null&&(ORIGIN+"/Aile/browser-native").equals(u.toString());}
    private void openBrowser(){if(Build.VERSION.SDK_INT>=28)startActivity(new Intent(this,BrowserActivity.class));else toast("Ailem Browser, Android 9 veya üzerine ihtiyaç duyar.");}
    private Dialog chatDialog;
    private static boolean miniUrl(Uri u){return u!=null&&"https".equals(u.getScheme())&&"chatgpt.com".equalsIgnoreCase(u.getHost())&&(u.getPort()==-1||u.getPort()==443)&&u.getUserInfo()==null&&"/".equals(u.getPath())&&"ailem-mini".equals(u.getFragment());}
    private static boolean chatUrl(Uri u){
        if(u==null||!"https".equals(u.getScheme())||u.getUserInfo()!=null||(u.getPort()!=-1&&u.getPort()!=443))return false;
        String h=u.getHost();return "chatgpt.com".equalsIgnoreCase(h)||"auth.openai.com".equalsIgnoreCase(h)||"auth0.openai.com".equalsIgnoreCase(h);
    }
    private void openMini(){
        if(isFinishing()||chatDialog!=null)return;
        Dialog dialog=new Dialog(this);chatDialog=dialog;
        LinearLayout box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);box.setBackgroundColor(Color.WHITE);
        LinearLayout bar=new LinearLayout(this);bar.setGravity(Gravity.END|Gravity.CENTER_VERTICAL);
        Button browser=new Button(this);browser.setText("Tarayıcıda aç");browser.setAllCaps(false);browser.setOnClickListener(v->openExternal(Uri.parse("https://chatgpt.com/")));
        Button close=new Button(this);close.setText("Kapat");close.setAllCaps(false);close.setOnClickListener(v->dialog.dismiss());
        bar.addView(browser,new LinearLayout.LayoutParams(-2,-2));bar.addView(close,new LinearLayout.LayoutParams(-2,-2));box.addView(bar,new LinearLayout.LayoutParams(-1,-2));
        WebView mini=new WebView(this);box.addView(mini,new LinearLayout.LayoutParams(-1,0,1));
        WebSettings settings=mini.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);settings.setSafeBrowsingEnabled(true);settings.setSupportMultipleWindows(false);
        mini.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){
                if(!r.isForMainFrame()||chatUrl(r.getUrl()))return false;
                if(r.hasGesture())openExternal(r.getUrl());return true;
            }
            @Override public void onReceivedSslError(WebView w,SslErrorHandler h,SslError e){h.cancel();}
        });
        mini.setWebChromeClient(new WebChromeClient(){@Override public void onPermissionRequest(PermissionRequest r){r.deny();}});
        mini.setDownloadListener((url,ua,disposition,mime,length)->{});
        dialog.setContentView(box);dialog.setOnDismissListener(d->{chatDialog=null;mini.stopLoading();mini.destroy();});
        dialog.show();if(dialog.getWindow()!=null){
            android.util.DisplayMetrics dm=getResources().getDisplayMetrics();
            dialog.getWindow().setLayout(Math.min((int)(dm.widthPixels*.94), (int)(520*dm.density)),(int)(dm.heightPixels*.80));
        }
        mini.loadUrl("https://chatgpt.com/");
    }
    // Native permission tools are only available through the visible toolbar.
    // No audio samples are stored, transmitted, or returned to the web page.
    private static final int NATIVE_MIC = 14;
    private boolean webCapturePrompt=false,nativeCapturePrompt=false,audioTestBusy=false;
    private PermissionRequest captureAwaitingResume;
    private volatile boolean foreground=false;
    @Override protected void onResume(){
        super.onResume();foreground=true;
        PermissionRequest r=captureAwaitingResume;captureAwaitingResume=null;
        if(r!=null)finishCapturePermission(r);
    }
    @Override protected void onPause(){foreground=false;super.onPause();}
    private boolean hasMic(){return checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED;}
    private boolean hasAudioSettings(){return checkSelfPermission(Manifest.permission.MODIFY_AUDIO_SETTINGS)==PackageManager.PERMISSION_GRANTED;}
    private void openAudioPermissionMenu(){
        if(isFinishing()||isDestroyed())return;
        String state="Mikrofon: "+(hasMic()?"Android izni açık":"Android izni gerekli")+
            "\nSesli görüşme ayarı: "+(hasAudioSettings()?"Hazır":"Eksik")+
            "\n\nMikrofon testi cihaz üzerinde kısa süre çalışır. Ses saklanmaz veya gönderilmez.";
        new AlertDialog.Builder(this).setTitle("Mikrofon ve arama izinleri").setMessage(state)
            .setPositiveButton(hasMic()?"Mikrofonu test et":"Mikrofon izni iste",(dialog,which)->{
                if(hasMic())requestNativeAudioTest();else askNativeMicrophone();
            })
            .setNeutralButton("Uygulama izinleri",(dialog,which)->{
                // Only this deliberate user action opens the OS app-info page.
                try{startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName())));}
                catch(ActivityNotFoundException e){toast("Uygulama izinleri ekranı açılamadı.");}
            })
            .setNegativeButton("Kapat",null).show();
    }
    private void askNativeMicrophone(){
        if(hasMic()){openAudioPermissionMenu();return;}
        if(webCapturePrompt||nativeCapturePrompt||audioTestBusy){toast("Önce mevcut izin işlemini tamamla.");return;}
        nativeCapturePrompt=true;
        try{requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},NATIVE_MIC);}
        catch(Exception e){nativeCapturePrompt=false;toast("Android izin penceresi açılamadı.");}
    }
    private void requestNativeAudioTest(){
        if(!hasMic()){askNativeMicrophone();return;}
        if(audioTestBusy||webCapturePrompt||nativeCapturePrompt||!foreground){toast("Önce devam eden izin işlemini tamamla.");return;}
        if(!onAilemPage()){toast("Önce Ailem sayfasını aç.");return;}
        // Do not open a competing capture while the web app is using the microphone.
        web.evaluateJavascript("(()=>{try{return !callState&&!recording&&!mediaPermissionProbe}catch(e){return false}})()",value->{
            if(!"true".equals(value)||!onAilemPage()||!foreground||isFinishing()||audioTestBusy||webCapturePrompt||nativeCapturePrompt){
                toast("Önce aramayı, ses kaydını veya izin testini bitir.");return;
            }
            audioTestBusy=true;toast("Android mikrofonu test ediliyor…");
            new Thread(()->{
                String result=testAudioInput();
                runOnUiThread(()->{
                    audioTestBusy=false;
                    if(!foreground||isFinishing()||isDestroyed())return;
                    new AlertDialog.Builder(this).setTitle("Android mikrofon testi").setMessage(result)
                       .setPositiveButton("Tamam",null).show();
                });
            },"ailem-mic-check").start();
        });
    }
    private String testAudioInput(){
        android.media.AudioRecord record=null;
        short[] buffer=new short[320];
        try{
            if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED||!foreground)return "Mikrofon izni veya uygulama erişimi yok.";
            int rate=16000;
            int min=android.media.AudioRecord.getMinBufferSize(rate,android.media.AudioFormat.CHANNEL_IN_MONO,android.media.AudioFormat.ENCODING_PCM_16BIT);
            if(min<=0){rate=48000;min=android.media.AudioRecord.getMinBufferSize(rate,android.media.AudioFormat.CHANNEL_IN_MONO,android.media.AudioFormat.ENCODING_PCM_16BIT);}
            if(min<=0)return "Android bir mikrofon ses biçimi seçemedi.";
            record=new android.media.AudioRecord.Builder()
                .setAudioSource(android.media.MediaRecorder.AudioSource.VOICE_COMMUNICATION)
                .setAudioFormat(new android.media.AudioFormat.Builder().setSampleRate(rate).setEncoding(android.media.AudioFormat.ENCODING_PCM_16BIT).setChannelMask(android.media.AudioFormat.CHANNEL_IN_MONO).build())
                .setBufferSizeInBytes(Math.max(min,rate/5)).build();
            if(record.getState()!=android.media.AudioRecord.STATE_INITIALIZED)return "Android görüşme mikrofonunu başlatamadı.";
            if(!foreground)return "Test iptal edildi.";
            record.startRecording();
            if(record.getRecordingState()!=android.media.AudioRecord.RECORDSTATE_RECORDING)return "Android mikrofon kaydını başlatamadı.";
            long until=android.os.SystemClock.elapsedRealtime()+900L;
            while(foreground&&android.os.SystemClock.elapsedRealtime()<until){
                int n=record.read(buffer,0,buffer.length,android.media.AudioRecord.READ_NON_BLOCKING);
                if(n>0)return "Android mikrofon erişimi başarılı. Şimdi Ailem ana panelinde İzinler → Mikrofon izni iste / test et ve aramayı dene.";
                if(n<0)return "Android mikrofonundan veri alınamadı (kod "+n+").";
                android.os.SystemClock.sleep(35);
            }
            return foreground?"Android mikrofonu açıldı ancak ses verisi alınamadı.":"Test iptal edildi.";
        }catch(SecurityException e){return "Android mikrofon erişimini reddetti. İzin durumunu kontrol et.";}
        catch(Exception e){return "Android görüşme mikrofonunu açamadı ("+e.getClass().getSimpleName()+").";}
        finally{
            if(record!=null){try{if(record.getRecordingState()==android.media.AudioRecord.RECORDSTATE_RECORDING)record.stop();}catch(Exception ignored){}try{record.release();}catch(Exception ignored){}}
            java.util.Arrays.fill(buffer,(short)0);
        }
    }
    private String[] safeCaptureResources(PermissionRequest r){
        if(r==null||!trustedOrigin(r.getOrigin())||!onAilemPage()||!foreground||isFinishing())return null;
        java.util.ArrayList<String> granted=new java.util.ArrayList<>();
        for(String resource:r.getResources()){
            if(!PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)&&!PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource))return null;
            if(!granted.contains(resource))granted.add(resource);
        }
        return granted.isEmpty()?null:granted.toArray(new String[0]);
    }
    private void finishCapturePermission(PermissionRequest r){
        if(r==null)return;
        try{
            String[] resources=safeCaptureResources(r),needed=resources==null?null:neededCapturePermissions(r);
            if(resources!=null&&needed!=null&&needed.length==0)r.grant(resources);
            else r.deny();
        }catch(IllegalStateException ignored){}
    }

    private String[] neededCapturePermissions(PermissionRequest request){
        java.util.ArrayList<String> out=new java.util.ArrayList<>();
        for(String resource:request.getResources()){
            String permission;
            if(PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource))permission=Manifest.permission.RECORD_AUDIO;
            else if(PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource))permission=Manifest.permission.CAMERA;
            else return null;
            if(checkSelfPermission(permission)!=PackageManager.PERMISSION_GRANTED&&!out.contains(permission))out.add(permission);
        }
        return out.toArray(new String[0]);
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
        LinearLayout content=new LinearLayout(this);content.setOrientation(LinearLayout.VERTICAL);
        LinearLayout toolbar=new LinearLayout(this);toolbar.setGravity(Gravity.END|Gravity.CENTER_VERTICAL);
        Button passwords=new Button(this);passwords.setText("Şifreler");passwords.setAllCaps(false);passwords.setOnClickListener(v->passwordMenu());
        Button micButton=new Button(this);micButton.setText("Mikrofon");micButton.setAllCaps(false);micButton.setOnClickListener(v->openAudioPermissionMenu());
        Button browserButton=new Button(this);browserButton.setText("Browser");browserButton.setAllCaps(false);browserButton.setOnClickListener(v->openBrowser());toolbar.addView(browserButton,new LinearLayout.LayoutParams(-2,-2));
        toolbar.addView(micButton,new LinearLayout.LayoutParams(-2,-2));
        toolbar.addView(passwords,new LinearLayout.LayoutParams(-2,-2));
        content.addView(toolbar,new LinearLayout.LayoutParams(-1,-2));
        FrameLayout pane=new FrameLayout(this);content.addView(pane,new LinearLayout.LayoutParams(-1,0,1));
        root.addView(content,new FrameLayout.LayoutParams(-1,-1));
        web = new WebView(this);
        pane.addView(web,new FrameLayout.LayoutParams(-1,-1));
        errorView = new LinearLayout(this); errorView.setOrientation(LinearLayout.VERTICAL);
        errorView.setGravity(Gravity.CENTER);errorView.setPadding(36,24,36,24);
        errorView.setBackgroundColor(Color.rgb(244,247,246));errorView.setVisibility(View.GONE);
        TextView title = new TextView(this);title.setText("Ailem'e bağlanılamadı");title.setTextSize(22);title.setTextColor(Color.rgb(20,55,47));
        TextView desc = new TextView(this);desc.setText("İnternet bağlantını kontrol edip tekrar dene.");desc.setPadding(0,16,0,16);desc.setGravity(Gravity.CENTER);
        Button retry = new Button(this);retry.setText("Tekrar dene");retry.setOnClickListener(v -> {errorView.setVisibility(View.GONE);web.loadUrl(PAGE+"?_ailem_refresh="+System.currentTimeMillis());});
        errorView.addView(title);errorView.addView(desc);errorView.addView(retry);
        pane.addView(errorView,new FrameLayout.LayoutParams(-1,-1));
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
        if(WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT))
            WebViewCompat.addDocumentStartJavaScript(web,NATIVE_VERSION,Collections.singleton(ORIGIN));
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
                if(!request.isForMainFrame()) return true;
                Uri uri=request.getUrl();if(trustedPage(uri))return false;
                if(request.hasGesture()&&onAilemPage()){if(browserCommand(uri))openBrowser();else if(miniUrl(uri))openMini();else openExternal(uri);}return true;
            }
            @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap favicon){
                if(microphone!=null){try{microphone.deny();}catch(IllegalStateException ignored){}microphone=null;}
                if(captureAwaitingResume!=null){try{captureAwaitingResume.deny();}catch(IllegalStateException ignored){}captureAwaitingResume=null;}
            }
            @Override public void onPageFinished(WebView view,String url){
                if(trustedPage(parse(url))){view.evaluateJavascript(NATIVE_VERSION,null);if(downloadScript!=null&&!useEarlyScript)view.evaluateJavascript(downloadScript,null);}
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
                    if(safeCaptureResources(r)==null||audioTestBusy||nativeCapturePrompt){r.deny();return;}
                    String[] permissions=neededCapturePermissions(r);
                    if(permissions==null){r.deny();return;}
                    if(permissions.length==0){finishCapturePermission(r);return;}
                    if(webCapturePrompt||captureAwaitingResume!=null){r.deny();return;}
                    microphone=r;webCapturePrompt=true;
                    try{requestPermissions(permissions,MIC);}
                    catch(Exception e){microphone=null;webCapturePrompt=false;r.deny();toast("Android izin isteği açılamadı.");}
                });
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest r){if(microphone==r)microphone=null;if(captureAwaitingResume==r)captureAwaitingResume=null;}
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
                    @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){if(r.isForMainFrame()){if(browserCommand(r.getUrl()))openBrowser();else if(miniUrl(r.getUrl()))openMini();else openExternal(r.getUrl());}w.destroy();return true;}
                };
                popup.setWebViewClient(client);((WebView.WebViewTransport)msg.obj).setWebView(popup);msg.sendToTarget();return true;
            }
        });
        web.loadUrl(PAGE+"?_ailem_refresh="+System.currentTimeMillis());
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
        if(code==MIC){PermissionRequest r=microphone;microphone=null;webCapturePrompt=false;if(r!=null){
            // Android may still be resuming after its permission dialog. Recheck the
            // trusted origin and permission on the UI queue, never grant unknown resources.
            if(foreground)finishCapturePermission(r);else captureAwaitingResume=r;
        }}
        if(code==NATIVE_MIC){nativeCapturePrompt=false;if(hasMic())toast("Android mikrofon izni verildi. Mikrofon düğmesinden test et.");
            else toast("Android mikrofon iznini vermedi. Mikrofon → Uygulama izinleri bölümünden kontrol et.");}
    }
    @Override public void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code==PASSWORD_AUTH){passwordAuthResult(result);return;}
        if(code==PICK&&chooser!=null){ValueCallback<Uri[]> cb=chooser;chooser=null;cb.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result,data));}
        if(code==SAVE){byte[] bytes=exportBytes;exportBytes=null;if(result==RESULT_OK&&data!=null&&bytes!=null){
            Uri dest=data.getData();new Thread(()->{try(OutputStream o=getContentResolver().openOutputStream(dest)){if(o==null)throw new IllegalStateException();o.write(bytes);runOnUiThread(()->toast("Dosya kaydedildi."));}catch(Exception e){runOnUiThread(()->toast("Dosya kaydedilemedi."));}finally{java.util.Arrays.fill(bytes,(byte)0);}}).start();
        }else if(bytes!=null)java.util.Arrays.fill(bytes,(byte)0);}
    }
    @Override public void onBackPressed(){if(web!=null&&web.canGoBack())web.goBack();else super.onBackPressed();}
    @Override public void onDestroy(){if(chooser!=null)chooser.onReceiveValue(null);if(microphone!=null)microphone.deny();if(captureAwaitingResume!=null)captureAwaitingResume.deny();clearTransfer();if(exportBytes!=null)java.util.Arrays.fill(exportBytes,(byte)0);pendingPassword=null;pendingFill=false;if(chatDialog!=null)chatDialog.dismiss();if(web!=null)web.destroy();super.onDestroy();}
}

