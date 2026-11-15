package com.jagwey.rei.companion;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.speech.RecognizerIntent;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

public class ReiActivity extends Activity {
    public static final String VERSION="3.0.3";
    final int BG=Color.BLACK, CARD=Color.rgb(10,10,10), RAISED=Color.rgb(20,20,20), BORDER=Color.argb(26,255,255,255), INK=Color.rgb(236,236,236), MUTED=Color.rgb(138,138,138), ACCENT=Color.WHITE, WARN=Color.rgb(255,184,107), GOOD=Color.rgb(120,220,150);
    final ExecutorService worker=Executors.newFixedThreadPool(3);
    final Handler main=new Handler();
    LinearLayout root,page,feed,connectionBox,nav,focusBox;
    ScrollView scroll;
    TextView pill,subtitle,connectionHint,taskState,currentReply,updatesStatus;
    EditText code,message;
    JSONArray history=new JSONArray();
    String screen="chat",activeJob="",approvalShown="",lastSession="",providerLabel="Bilgisayar modeli";
    boolean online=false,checking=false,sending=false,destroyed=false,jobPolling=false;
    final Runnable heartbeat=new Runnable(){public void run(){if(!destroyed){refresh(false);main.postDelayed(this,6000);}}};
    final Runnable jobTick=()->pollJob();
    final Runnable focusTick=new Runnable(){public void run(){if(!destroyed&&screen.equals("focus")){fetchPresence();main.postDelayed(this,3000);}}};

    int dp(int n){return (int)(n*getResources().getDisplayMetrics().density+.5f);}
    GradientDrawable shape(int color,int radius){GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(radius));d.setStroke(dp(1),BORDER);return d;}
    TextView label(String value,int size,int color){TextView t=new TextView(this);t.setText(value);t.setTextColor(color);t.setTextSize(size);t.setPadding(0,dp(3),0,dp(5));return t;}
    LinearLayout column(){LinearLayout v=new LinearLayout(this);v.setOrientation(LinearLayout.VERTICAL);return v;}
    LinearLayout card(LinearLayout parent,String heading){
        LinearLayout v=column();v.setPadding(dp(17),dp(15),dp(17),dp(15));v.setBackground(shape(CARD,18));
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.topMargin=dp(12);parent.addView(v,p);
        if(!heading.isEmpty()){TextView t=label(heading,16,INK);t.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));v.addView(t);}return v;
    }
    Button button(LinearLayout parent,String title,boolean primary,View.OnClickListener action){
        Button b=new Button(this);b.setText(title);b.setTextSize(14);b.setAllCaps(false);b.setTextColor(primary?Color.BLACK:INK);b.setStateListAnimator(null);
        GradientDrawable bg=shape(primary?ACCENT:RAISED,25);if(primary)bg.setStroke(0,0);b.setBackground(bg);
        b.setOnClickListener(action);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,dp(50));p.topMargin=dp(7);parent.addView(b,p);return b;
    }
    EditText input(LinearLayout parent,String hint){EditText e=new EditText(this);e.setBackground(shape(RAISED,14));e.setTextColor(INK);e.setTextSize(16);e.setHintTextColor(MUTED);e.setHint(hint);e.setPadding(dp(14),dp(12),dp(14),dp(12));LinearLayout.LayoutParams ip=new LinearLayout.LayoutParams(-1,-2);ip.topMargin=dp(8);parent.addView(e,ip);return e;}
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        root=column();root.setBackgroundColor(BG);root.setPadding(dp(20),dp(24),dp(20),dp(14));setContentView(root);
        if(Build.VERSION.SDK_INT>=30)root.setOnApplyWindowInsetsListener((v,i)->{android.graphics.Insets s=i.getInsets(WindowInsets.Type.systemBars());root.setPadding(dp(20),s.top+dp(12),dp(20),s.bottom+dp(8));return i;});
        LinearLayout header=new LinearLayout(this);header.setGravity(Gravity.CENTER_VERTICAL);root.addView(header,new LinearLayout.LayoutParams(-1,dp(76)));
        ImageView icon=new ImageView(this);icon.setImageResource(getResources().getIdentifier("rei_icon","drawable",getPackageName()));header.addView(icon,new LinearLayout.LayoutParams(dp(44),dp(44)));
        LinearLayout heading=column();LinearLayout.LayoutParams hp=new LinearLayout.LayoutParams(0,-2,1);hp.leftMargin=dp(12);header.addView(heading,hp);
        TextView brand=label("REI",24,INK);brand.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));brand.setLetterSpacing(.18f);heading.addView(brand);subtitle=label("Kişisel ajan • Bilgisayarına bağlı",12,MUTED);subtitle.setSingleLine(true);subtitle.setEllipsize(android.text.TextUtils.TruncateAt.END);heading.addView(subtitle);
        pill=label("BAĞLANIYOR",10,WARN);pill.setSingleLine(true);pill.setGravity(Gravity.CENTER);pill.setPadding(dp(6),dp(6),dp(6),dp(6));pill.setBackground(shape(BG,14));header.addView(pill,new LinearLayout.LayoutParams(dp(108),-2));
        page=column();root.addView(page,new LinearLayout.LayoutParams(-1,0,1));
        nav=new LinearLayout(this);nav.setPadding(dp(4),dp(4),dp(4),dp(4));nav.setBackground(shape(CARD,26));LinearLayout.LayoutParams np=new LinearLayout.LayoutParams(-1,dp(54));np.topMargin=dp(6);root.addView(nav,np);
        String[] names={"Sohbet","Cihaz","Kontrol","Bağlantı"};String[] ids={"chat","focus","tasks","settings"};
        for(int i=0;i<names.length;i++){final String id=ids[i];TextView b=label(names[i],13,MUTED);b.setTag(id);b.setGravity(Gravity.CENTER);b.setPadding(0,0,0,0);b.setOnClickListener(v->showPage(id));nav.addView(b,new LinearLayout.LayoutParams(0,-1,1));}
        try{String stored=Api.readEncrypted(this,"history");if(!stored.isEmpty())history=new JSONArray(stored);}catch(Exception ignored){}
        activeJob=getSharedPreferences("rei",0).getString("active_job","");lastSession=getSharedPreferences("rei",0).getString("server_session","");
        if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA}, 303);
        }
        showPage("chat");main.post(heartbeat);handleBootstrap(getIntent());
    }
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);handleBootstrap(intent);}
    void handleBootstrap(Intent intent){String pin=intent.getStringExtra("pair_code");if(pin!=null&&pin.matches("[0-9]{6}")){intent.removeExtra("pair_code");pair(pin);}}
    void showPage(String id){
        String draft=message!=null?message.getText().toString():getSharedPreferences("rei",0).getString("draft","");
        getSharedPreferences("rei",0).edit().putString("draft",draft).apply();screen=id;page.removeAllViews();currentReply=null;taskState=null;message=null;connectionBox=null;focusBox=null;main.removeCallbacks(focusTick);
        for(int i=0;i<nav.getChildCount();i++){TextView t=(TextView)nav.getChildAt(i);boolean on=id.equals(t.getTag());t.setTextColor(on?Color.BLACK:MUTED);t.setBackground(on?shape(ACCENT,22):null);}
        scroll=new ScrollView(this);scroll.setFillViewport(true);LinearLayout content=column();scroll.addView(content);page.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        if(id.equals("chat")){
            connectionBox=connectionCard(content);connectionBox.setVisibility(online?View.GONE:View.VISIBLE);
            LinearLayout intro=card(content,history.length()==0?"Merhaba, ben Rei.":"Sohbetin");
            intro.addView(label(history.length()==0?"Ne yapmamı istersin? Bilgisayarındaki model ve bağlantılarla senin için adım adım çalışırım.":providerLabel,history.length()==0?17:12,MUTED));
            LinearLayout quick=new LinearLayout(this);intro.addView(quick);
            smallButton(quick,"Spotify",v->send("Spotify’da şu an ne çalıyor?","spotify"));smallButton(quick,"Telefon",v->send("Telefon bağlantısını göster","phone"));
            feed=column();content.addView(feed);renderHistory();
            if(!activeJob.isEmpty()){taskState=label("Görev devam ediyor…",12,ACCENT);content.addView(taskState);currentReply=bubble("REI","Düşünüyorum…",false);pollJob();}
            LinearLayout composer=new LinearLayout(this);composer.setGravity(Gravity.CENTER_VERTICAL);composer.setPadding(dp(16),dp(4),dp(5),dp(4));composer.setBackground(shape(RAISED,28));
            LinearLayout.LayoutParams cp=new LinearLayout.LayoutParams(-1,-2);cp.topMargin=dp(8);page.addView(composer,cp);
            message=new EditText(this);message.setBackground(null);message.setTextColor(INK);message.setHintTextColor(MUTED);message.setTextSize(16);message.setHint("Rei’ye sor veya görev ver…");message.setMaxLines(4);message.setText(draft);composer.addView(message,new LinearLayout.LayoutParams(0,-2,1));
            composer.addView(roundButton("\uD83C\uDF99",false,v->voice()));composer.addView(roundButton("\u2191",true,v->send(message.getText().toString().trim(),"chat")));
        }else if(id.equals("focus")){
            LinearLayout intro=card(content,"Cihazlar");intro.addView(label("Arc reactor ve masa robotu bilgisayardaki Rei durum hattından okunur.",14,MUTED));
            focusBox=card(content,"");focusBox.addView(label("Durum alınıyor…",15,MUTED));
            card(content,"Uzaktan").addView(label("Ses, ekran görüntüsü ve motor durdurma bilgisayara gider.",14,MUTED));
            button(content,"Sesi aç",false,v->remote("volume_up"));
            button(content,"Sesi kıs",false,v->remote("volume_down"));
            button(content,"Ekran görüntüsü",false,v->remote("screenshot"));
            button(content,"Rei dur",true,v->remote("estop"));
            main.post(focusTick);
        }else if(id.equals("tasks")){
            card(content,"Görev geçmişi").addView(label("Telefondan başlattığın son görevler ve işlem adımları.",14,MUTED));
            feed=column();content.addView(feed);button(content,"Görevleri yenile",true,v->fetchTasks());fetchTasks();
        }else{
            connectionBox=connectionCard(content);
            LinearLayout model=card(content,"Model ve hesaplar");model.addView(label(providerLabel,15,INK));model.addView(label("API anahtarları bilgisayarında kalır. Rei, bilgisayardaki seçili model ve hesap bağlantılarını kullanır.",14,MUTED));
            LinearLayout alerts=card(content,"Önemli bildirimler");alerts.addView(label("Görev sonucu, hata ve işlem onayı için bildirir. USB veya güvenli kablosuz bağlantı gerekir. Android sürekli izlemeyi durdurursa yaklaşık 15 dakikalık arka plan kontrolü devam eder; pil ayarları teslimi erteleyebilir.",14,MUTED));
            button(alerts,"Bildirim izlemeyi aç",false,v->startMonitor());button(alerts,"İzlemeyi durdur",false,v->{getSharedPreferences("rei",0).edit().putBoolean("notifications_enabled",false).apply();ReiWakeJob.cancel(this);stopService(new Intent(this,MonitorService.class));toast("Bildirim izleme durduruldu.");});
            LinearLayout updates=card(content,"Uygulama güncellemesi");updatesStatus=label("REI Android "+VERSION,14,MUTED);updates.addView(updatesStatus);
            button(updates,"GitHub’dan güncellemeyi kontrol et",true,v->Updates.check(this,updatesStatus));
            button(updates,"İndirilen güncellemeyi kur",false,v->Updates.openDownloaded(this,updatesStatus));
            LinearLayout privacy=card(content,"Cihazında");privacy.addView(label("Eşleştirme anahtarı ve sohbet geçmişi Android anahtar deposuyla şifrelenir. Bilgisayarda izin verilmemiş araçlar telefondan açılamaz.",13,MUTED));
            button(privacy,"Bu telefondaki sohbeti temizle",false,v->new AlertDialog.Builder(this).setTitle("Sohbeti temizle?").setMessage("Yalnızca telefondaki sohbet geçmişi kaldırılır.").setNegativeButton("Vazgeç",null).setPositiveButton("Temizle",(d,w)->{history=new JSONArray();saveHistory();toast("Telefon sohbeti temizlendi.");}).show());
        }
    }
    TextView roundButton(String glyph,boolean primary,View.OnClickListener action){TextView b=label(glyph,primary?20:17,primary?Color.BLACK:INK);b.setGravity(Gravity.CENTER);b.setPadding(0,0,0,0);GradientDrawable d=shape(primary?ACCENT:RAISED,22);if(primary)d.setStroke(0,0);b.setBackground(d);b.setOnClickListener(action);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(dp(44),dp(44));p.leftMargin=dp(6);b.setLayoutParams(p);return b;}
    Button smallButton(LinearLayout row,String title,View.OnClickListener action){Button b=new Button(this);b.setText(title);b.setAllCaps(false);b.setTextColor(INK);b.setTextSize(13);b.setStateListAnimator(null);b.setBackground(shape(BG,20));b.setOnClickListener(action);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,dp(46),1);p.setMargins(dp(2),dp(5),dp(2),0);row.addView(b,p);return b;}
    LinearLayout connectionCard(LinearLayout parent){
        LinearLayout box=card(parent,online?"Bilgisayarın bağlı":"Rei’ye bağlan");
        connectionHint=label(online?"Bilgisayar bağlantısı hazır. Eşleştirme kayıtlı.":"USB veya güvenli kablosuz bağlantıyı ayarla. Bilgisayardaki Rei açık olmalı.",14,MUTED);box.addView(connectionHint);
        EditText server=new EditText(this);server.setTextColor(INK);server.setSingleLine(true);server.setText(Api.base(this));server.setHint("http://192.168.1.38:7777");box.addView(server);
        EditText tokenBox=new EditText(this);tokenBox.setTextColor(INK);tokenBox.setSingleLine(true);tokenBox.setHintTextColor(MUTED);tokenBox.setHint("Pano jetonu veya rei://pair");box.addView(tokenBox);
        button(box,"QR ile eşleştir",true,v->startActivityForResult(new Intent(this, QrScanActivity.class), 404));
        button(box,"Adres ve jetonu kaydet",false,v->{try{
            String srv=server.getText().toString().trim();
            String tok=tokenBox.getText().toString().trim();
            if(tok.startsWith("rei://")){Api.applyLink(this,tok,null);}
            else if(srv.startsWith("rei://")){Api.applyLink(this,srv,tok.isEmpty()?null:tok);}
            else{Api.applyLink(this,srv,tok);}
            server.setText(Api.base(this));online=false;toast("Kaydedildi: "+Api.base(this));refresh(true);
        }catch(Exception e){toast("Adres veya jeton okunamadı: "+e.getMessage());}});
        button(box,"USB (127.0.0.1:7777)",false,v->{try{Api.applyLink(this,Api.BASE,tokenBox.getText().toString().trim());server.setText(Api.BASE);online=false;showPage("settings");refresh(true);}catch(Exception ignored){}});
        button(box,"Telefon ajanı izinlerini ayarla",false,v->{
            new AlertDialog.Builder(this).setTitle("REI telefon ajanı")
              .setMessage("Ekrandaki uygulama kontrolleri bilgisayardaki REI’ye iletilebilir. Şifre alanları okunmaz. Dokunma, metin girme ve uygulama açma işlemleri telefonda ayrıca onaylanır. Android Erişilebilirlik ayarında REI’yi kendin açmalısın. Devam edilsin mi?")
              .setPositiveButton("Etkinleştir ve ayarları aç",(d,w)->{getSharedPreferences("rei",0).edit().putBoolean("phone_agent_enabled",true).apply();startActivity(new Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS));})
              .setNegativeButton("Vazgeç",null).show();
        });
        button(box,"Telefon ajanını kapat",false,v->{getSharedPreferences("rei",0).edit().putBoolean("phone_agent_enabled",false).apply();toast("Telefon ajanı komutları kapatıldı. Android ayarından hizmeti de kapatabilirsin.");});
        code=input(box,"6 haneli eşleştirme kodu");code.setInputType(InputType.TYPE_CLASS_NUMBER);
        button(box,"Kodu kullanarak eşleştir",true,v->pair(server.getText().toString().trim(), code.getText().toString().trim()));button(box,"Bağlantıyı yeniden dene",false,v->refresh(true));
        box.addView(label("QR: bilgisayarda Rei panosu, Telefon sekmesi. USB için adb reverse tcp:7777 tcp:7777.",12,MUTED));return box;
    }
    void setConnection(boolean connected,boolean needsPair,String detail){
        if(destroyed)return;boolean changed=online!=connected;online=connected;
        pill.setText(connected?"BAĞLI":needsPair?"EŞLEŞTİR":"BAĞLANTI YOK");pill.setTextColor(connected?GOOD:WARN);
        if(connectionBox!=null){if(screen.equals("chat"))connectionBox.setVisibility(connected?View.GONE:View.VISIBLE);connectionHint.setText(detail);}
        if(!connected){subtitle.setText(needsPair?"Eşleştirme gerekiyor":"Bilgisayar bağlantısı bekleniyor");if(changed){if(screen.equals("tasks")){showPage("settings");connectionHint.setText(detail);}scroll.post(()->scroll.fullScroll(View.FOCUS_UP));}}
        if(connected&&!activeJob.isEmpty())pollJob();if(changed&&connected&&screen.equals("tasks"))fetchTasks();
    }
    void refresh(boolean manual){if(checking||destroyed)return;checking=true;worker.execute(()->{try{
        JSONObject result=Api.request(this,"/rei/health",null,false);String session=result.optString("version","3");
        String provider="Rei";String model=result.optString("version");boolean ready=result.optBoolean("ok");
        main.post(()->{checking=false;providerLabel=(provider.isEmpty()?"Bilgisayar modeli":provider)+(model.isEmpty()?"":" · "+model);
            subtitle.setText(ready?"Ajan hazır • "+provider:"Bilgisayar bağlı • Model hazırlanıyor");
            if(!lastSession.isEmpty()&&!lastSession.equals(session)&&!activeJob.isEmpty()){activeJob="";getSharedPreferences("rei",0).edit().remove("active_job").apply();addHistory("REI","Bilgisayar bağlantısı yeniden başladı. Önceki görevin sonucu doğrulanamadı; görevi otomatik tekrar çalıştırmadım.");if(screen.equals("chat"))showPage("chat");}
            lastSession=session;getSharedPreferences("rei",0).edit().putString("server_session",session).apply();setConnection(true,false,ready?"Bilgisayar ve ajan hazır.":"Bağlantı hazır; bilgisayarda Rei ana uygulamasını aç.");if(manual)toast("Bağlantı kontrol edildi.");});
    }catch(Exception e){main.post(()->{checking=false;boolean auth=e instanceof Api.ApiError&&((Api.ApiError)e).status==401;setConnection(false,auth,auth?"Eşleştirme gerekli ("+Api.base(this)+"). QR okutun veya 6 haneli kodu girin.":"Sunucuya ulaşılamadı ("+Api.base(this)+"). Bilgisayarda REI açık olmalı; Wi-Fi için Güvenlik Duvarı 7777 izni veya USB kablosuyla adb reverse gerekir.");});}});}
    void pair(String rawPin){pair(null,rawPin);}
    void pair(String targetServer,String rawPin){
        String pin=rawPin==null?"":rawPin.replaceAll("\\s+","");
        if(!pin.matches("[0-9]{6}")){toast("6 haneli kodu gir.");return;}
        pill.setText("EŞLEŞİYOR");
        worker.execute(()->{try{
            if(targetServer!=null&&!targetServer.trim().isEmpty()) Api.applyLink(this,targetServer.trim(),null);
            JSONObject body=new JSONObject();body.put("code",pin);
            JSONObject result=Api.request(this,"/pair",body,true);
            Api.saveToken(this,result.getString("token"));
            main.post(()->{if(code!=null)code.setText("");toast("Eşleştirme tamamlandı.");refresh(true);startMonitor();});
        }catch(Exception e){main.post(()->{
            boolean badCode=e instanceof Api.ApiError&&((Api.ApiError)e).status==401;
            boolean denied=e instanceof Api.ApiError&&((Api.ApiError)e).status==403;
            String msg=badCode?"Eşleştirme kodu geçersiz veya süresi dolmuş ("+Api.base(this)+")."
                :denied?"Bilgisayar erişimi reddetti (yalnızca aynı yerel ağ / LAN)."
                :"Bilgisayara ulaşılamadı ("+Api.base(this)+"). IP adresini, aynı Wi-Fi ağını ve Windows Güvenlik Duvarı port 7777 iznini kontrol et.";
            setConnection(false,badCode,msg);
            toast(msg);
        });}});
    }
    void addHistory(String role,String text){try{JSONObject item=new JSONObject();item.put("role",role);item.put("text",text);history.put(item);while(history.length()>30)history.remove(0);saveHistory();}catch(Exception ignored){}}
    void saveHistory(){try{Api.saveEncrypted(this,"history",history.toString());}catch(Exception ignored){toast("Sohbet geçmişi kaydedilemedi.");}}
    void renderHistory(){for(int i=0;i<history.length();i++){JSONObject item=history.optJSONObject(i);if(item!=null)bubble(item.optString("role"),item.optString("text"),item.optString("role").equals("Sen"));}}
    TextView bubble(String role,String value,boolean user){LinearLayout box=column();box.setPadding(dp(15),dp(12),dp(15),dp(12));if(user)box.setBackground(shape(RAISED,20));else box.setPadding(dp(2),dp(6),dp(8),dp(6));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.topMargin=dp(12);p.leftMargin=user?dp(48):0;p.rightMargin=0;feed.addView(box,p);box.addView(label(role,11,MUTED));TextView body=label(value,16,INK);body.setTextIsSelectable(true);box.addView(body);scroll.post(()->scroll.fullScroll(View.FOCUS_DOWN));return body;}
    void send(String value,String kind){
        if(value.isEmpty())return;if(!online){showPage("settings");toast("Önce bilgisayardaki Rei’ye bağlan.");return;}if(sending||!activeJob.isEmpty()){toast("Önce mevcut görevin tamamlanmasını bekle.");return;}
        if(!screen.equals("chat"))showPage("chat");sending=true;addHistory("Sen",value);bubble("Sen",value,true);currentReply=bubble("REI","Görevin iletiliyor…",false);taskState=label("Bağlanıyor…",12,ACCENT);feed.addView(taskState);
        if(message!=null)message.setText("");getSharedPreferences("rei",0).edit().remove("draft").apply();
        worker.execute(()->{try{JSONObject body=new JSONObject();body.put("text",value);body.put("kind",kind);JSONObject heard=Api.request(this,"/rei/assistant/hear",body,false);
            String answer=heard.optString("briefing");
            if(answer.isEmpty()&&heard.optJSONObject("dev")!=null)answer=heard.optJSONObject("dev").optString("text", heard.optJSONObject("dev").toString());
            if(answer.isEmpty())answer=heard.optBoolean("wake")?"Dinliyorum.":heard.optBoolean("estop_phrase")?"Durdu.":"Rei aldı: "+value;
            final String said=answer;
            main.post(()->{sending=false;activeJob="";if(currentReply!=null)currentReply.setText(said);addHistory("REI",said);if(taskState!=null)taskState.setText("Tamamlandı");});}
        catch(Exception e){main.post(()->{sending=false;String error="Görevin alındığı doğrulanamadı. Görevler bölümünden kontrol et; otomatik tekrar göndermedim.";if(currentReply!=null)currentReply.setText(error);addHistory("REI",error);refresh(false);});}});
    }
    void pollJob(){if(jobPolling||activeJob.isEmpty()||destroyed)return;main.removeCallbacks(jobTick);jobPolling=true;String id=activeJob;worker.execute(()->{try{
        JSONObject result=Api.request(this,"/jobs/"+id,null,false);main.post(()->{jobPolling=false;if(!activeJob.equals(id))return;String state=result.optString("state");
            if(state.equals("completed")||state.equals("failed")){String answer=result.optString("reply","Görev yanıtı tamamlandı.");activeJob="";approvalShown="";getSharedPreferences("rei",0).edit().remove("active_job").apply();addHistory("REI",answer);if(currentReply!=null)currentReply.setText(answer);if(taskState!=null)taskState.setText(state.equals("failed")?"Görev tamamlanamadı":"Tamamlandı");if(screen.equals("tasks"))fetchTasks();return;}
            JSONArray steps=result.optJSONArray("steps");if(taskState!=null)taskState.setText(state.equals("approval_required")?"Onayın gerekiyor":steps!=null&&steps.length()>0?steps.optString(steps.length()-1):"Rei düşünüyor ve çalışıyor…");
            String partial=result.optString("partial");if(currentReply!=null&&!partial.isEmpty())currentReply.setText(partial);
            JSONObject approval=result.optJSONObject("approval");if(approval!=null)showApproval(approval);main.postDelayed(jobTick,1500);
        });}catch(Exception e){main.post(()->{jobPolling=false;if(e instanceof Api.ApiError&&((Api.ApiError)e).status==404){activeJob="";approvalShown="";getSharedPreferences("rei",0).edit().remove("active_job").apply();String notice="Bu görevin sonucu artık bilgisayarda bulunamıyor. Tekrar çalıştırmadım; istersen yeniden görev verebilirsin.";addHistory("REI",notice);if(currentReply!=null)currentReply.setText(notice);if(taskState!=null)taskState.setText("Sonuç bulunamadı");return;}setConnection(false,false,"Görev bağlantısı kesildi. Bağlantı gelince aynı görevi sorgulamaya devam edeceğim.");});}});}
    void showApproval(JSONObject value){String id=value.optString("id");if(id.equals(approvalShown)||isFinishing())return;approvalShown=id;
        new AlertDialog.Builder(this).setTitle("Bu işleme izin veriyor musun?").setMessage(value.optString("description")+"\n\nBu izin yalnızca gösterilen işlem içindir.")
            .setCancelable(false).setNegativeButton("Reddet",(d,w)->answerApproval(id,false)).setPositiveButton("İzin ver",(d,w)->answerApproval(id,true)).show();
    }
    void answerApproval(String id,boolean yes){worker.execute(()->{try{JSONObject body=new JSONObject();body.put("approved",yes);Api.request(this,"/approvals/"+id,body,false);main.post(()->toast(yes?"İşlem onaylandı.":"İşlem reddedildi."));}catch(Exception e){main.post(()->{approvalShown="";toast("Onay iletilemedi veya süresi doldu.");});}});}
    void fetchTasks(){if(!screen.equals("tasks"))return;worker.execute(()->{try{JSONArray jobs=Api.request(this,"/jobs",null,false).optJSONArray("jobs");main.post(()->{if(!screen.equals("tasks"))return;feed.removeAllViews();if(jobs==null||jobs.length()==0){feed.addView(label("Henüz görev yok. Sohbetten ilk görevini gönder.",16,MUTED));return;}for(int i=0;i<jobs.length();i++){JSONObject j=jobs.optJSONObject(i);if(j==null)continue;LinearLayout c=card(feed,j.optString("prompt"));String state=j.optString("state");c.addView(label(state.equals("completed")?"Tamamlandı":state.equals("failed")?"Tamamlanamadı":state.equals("approval_required")?"Onay bekliyor":"Çalışıyor",13,ACCENT));c.addView(label(j.optString("reply"),14,MUTED));final String id=j.optString("id");if(state.equals("running")||state.equals("approval_required"))button(c,"Görevi aç",false,v->{activeJob=id;getSharedPreferences("rei",0).edit().putString("active_job",id).apply();showPage("chat");});}});}catch(Exception e){main.post(()->{if(screen.equals("tasks")){feed.removeAllViews();feed.addView(label("Görevler için bilgisayar bağlantısı gerekli.",16,WARN));}});}});}
    void fetchPresence(){worker.execute(()->{try{JSONObject state=Api.request(this,"/rei/state",null,false);JSONObject devices=Api.request(this,"/rei/devices",null,false);state.put("devices",devices.opt("devices"));main.post(()->showDevices(state));}catch(Exception e){main.post(()->{if(focusBox!=null){focusBox.removeAllViews();focusBox.addView(label("Cihaz durumu icin bilgisayar baglantisi gerekli.",15,WARN));}});}});}
    void showPresence(JSONObject r){if(focusBox==null)return;focusBox.removeAllViews();JSONObject f=r.optJSONObject("focus");
        if(!r.optBoolean("active")){focusBox.addView(label("Kamera takibi kapalı",20,INK));focusBox.addView(label("Bilgisayarda kamerayı ve yüz/vücut takibini aç.",14,MUTED));return;}
        if(f!=null){String state=f.optString("state");TextView big=label(f.optString("label"),26,state.equals("focused")?GOOD:state.equals("idle")?INK:WARN);big.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));focusBox.addView(big);
            long sec=f.optLong("focused_seconds");LinearLayout stats=new LinearLayout(this);focusBox.addView(stats);
            stat(stats,String.format(java.util.Locale.ROOT,"%02d:%02d",sec/60,sec%60),"odak süresi");stat(stats,"%"+f.optInt("score"),"skor");stat(stats,String.valueOf(f.optInt("distractions")),"dağılma");}
        else focusBox.addView(label("Takip açık • odak modu kapalı",18,INK));
        JSONArray lines=r.optJSONArray("lines");if(lines!=null)for(int i=0;i<lines.length();i++)focusBox.addView(label(lines.optString(i),14,MUTED));}
    void stat(LinearLayout row,String value,String caption){LinearLayout c=column();c.setPadding(dp(12),dp(10),dp(12),dp(10));c.setBackground(shape(RAISED,14));c.addView(label(value,20,INK));c.addView(label(caption,11,MUTED));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);p.setMargins(0,dp(8),dp(6),dp(8));row.addView(c,p);}
    void showDevices(JSONObject state){if(focusBox==null)return;focusBox.removeAllViews();
        String mode=state.optString("state","idle");TextView big=label(mode,26,mode.equals("alert")?WARN:GOOD);big.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));focusBox.addView(big);
        org.json.JSONObject reactor=state.optJSONObject("reactor");if(reactor!=null)focusBox.addView(label("Reactor "+reactor.optString("color","")+" "+reactor.optString("mode",""),16,INK));
        org.json.JSONArray devices=state.optJSONArray("devices");if(devices!=null)for(int i=0;i<devices.length();i++){org.json.JSONObject d=devices.optJSONObject(i);if(d!=null)focusBox.addView(label(d.optString("id")+" · "+d.optString("status",d.optString("kind","")),14,MUTED));}
        if(devices==null)focusBox.addView(label("Cihaz listesi bos. Bilgisayardaki taklitler acik olmali.",14,MUTED));}
    void remote(String op){if(!online){toast("Once Rei'ye baglan.");return;}worker.execute(()->{try{JSONObject body=new JSONObject();
        if(op.equals("estop"))Api.request(this,"/rei/estop",body,false);else{body.put("op",op);Api.request(this,"/rei/pc",body,false);}
        main.post(()->toast(op.equals("estop")?"Motorlar durdu.":"Komut gitti: "+op));}catch(Exception e){main.post(()->toast("Komut gitmedi."));}});}
    void voice(){Intent intent=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE,"tr-TR");intent.putExtra(RecognizerIntent.EXTRA_PROMPT,"Rei’ye söyle");try{startActivityForResult(intent,202);}catch(Exception e){toast("Bu telefonda sesle yazma hizmeti bulunamadı.");}}
    @Override protected void onActivityResult(int r,int result,Intent data){super.onActivityResult(r,result,data);
        if(r==404&&result==RESULT_OK){toast("QR eslestirildi.");refresh(true);return;}
        if(r==202&&result==RESULT_OK&&data!=null){ArrayList<String> words=data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);if(words!=null&&!words.isEmpty()){if(!screen.equals("chat"))showPage("chat");if(message!=null)message.setText(words.get(0));send(words.get(0),"voice");}}}
    void startMonitor(){if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},101);return;}getSharedPreferences("rei",0).edit().putBoolean("notifications_enabled",true).apply();boolean background=ReiWakeJob.schedule(this);try{startForegroundService(new Intent(this,MonitorService.class));if(!background)toast("Sürekli izleme açık; Android arka plan kontrolünü planlayamadı.");}catch(Exception e){toast(background?"Arka plan bildirim kontrolü açık. Sürekli izleme için uygulama açıkken tekrar dene.":"Android bildirim izleme başlatılamadı. Uygulama açıkken tekrar dene.");}}
    @Override public void onRequestPermissionsResult(int r,String[]p,int[]g){super.onRequestPermissionsResult(r,p,g);if(r==101&&g.length>0&&g[0]==PackageManager.PERMISSION_GRANTED)startMonitor();}
    void toast(String text){Toast.makeText(this,text,Toast.LENGTH_LONG).show();}
    @Override protected void onResume(){super.onResume();if(page!=null)refresh(false);}
    @Override protected void onPause(){if(message!=null)getSharedPreferences("rei",0).edit().putString("draft",message.getText().toString()).apply();super.onPause();}
    @Override protected void onDestroy(){destroyed=true;main.removeCallbacksAndMessages(null);worker.shutdown();super.onDestroy();}
}
