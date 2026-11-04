package com.jagwey.rei.companion;

import android.accessibilityservice.AccessibilityService;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.WindowManager;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Button;
import android.graphics.Color;
import android.os.Handler;
import android.os.Bundle;
import android.content.Intent;
import org.json.JSONObject;
import org.json.JSONArray;
import java.util.HashMap;
import java.util.HashSet;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

public class PhoneAgent extends AccessibilityService {
    final Handler main=new Handler();
    final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
    final HashMap<String,AccessibilityNodeInfo> nodes=new HashMap<>();
    final HashSet<String> handled=new HashSet<>();
    String snapshot="";long observedAt=0;int windowId=-1;
    LinearLayout approval=null;
    @Override protected void onServiceConnected(){worker.scheduleWithFixedDelay(()->poll(),2,5,TimeUnit.SECONDS);}
    @Override public void onAccessibilityEvent(AccessibilityEvent event){}
    @Override public void onInterrupt(){clearNodes();}
    @Override public void onDestroy(){worker.shutdownNow();removeApproval();clearNodes();super.onDestroy();}
    void clearNodes(){for(AccessibilityNodeInfo n:nodes.values())n.recycle();nodes.clear();snapshot="";}
    void poll(){
        if(!getSharedPreferences("rei",0).getBoolean("phone_agent_enabled",false))return;
        try{JSONArray commands=Api.request(this,"/phone/commands",null,false).optJSONArray("commands");
            if(commands==null)return;
            for(int i=0;i<commands.length();i++){JSONObject c=commands.getJSONObject(i);String id=c.getString("id");
                synchronized(handled){if(handled.contains(id))continue;if(handled.size()>200)handled.clear();handled.add(id);}
                main.post(()->receive(c));break;
            }
        }catch(Exception ignored){}
    }
    void receive(JSONObject command){
        String id=command.optString("id");JSONObject args=command.optJSONObject("args");if(args==null)return;
        if(command.optDouble("expires")*1000<System.currentTimeMillis()){answer(id,false,"Komutun süresi doldu.",null);return;}
        if(args.optString("action").equals("observe")){execute(id,args);return;}
        if(approval!=null){answer(id,false,"Başka bir telefon onayı bekleniyor.",null);return;}
        approval=new LinearLayout(this);approval.setOrientation(LinearLayout.VERTICAL);approval.setPadding(24,24,24,24);approval.setBackgroundColor(Color.rgb(12,35,47));
        TextView title=new TextView(this);title.setTextColor(Color.WHITE);title.setTextSize(17);title.setText("REI telefon işlemi\n"+args.optString("action")+"\n"+args.optString("package")+"\n"+args.optString("text").substring(0,Math.min(200,args.optString("text").length())));approval.addView(title);
        Button yes=new Button(this);yes.setText("Bu işleme izin ver");approval.addView(yes);
        Button no=new Button(this);no.setText("Reddet");approval.addView(no);
        final String source=Api.base(this);
        yes.setOnClickListener(v->{removeApproval();worker.execute(()->{
            try{JSONObject status=Api.request(this,"/status",null,false);
                if(!source.equals(Api.base(this))||!status.optBoolean("computer_access")||command.optDouble("expires")*1000<System.currentTimeMillis())throw new Exception();
                main.postDelayed(()->execute(id,args),250);
            }catch(Exception e){answer(id,false,"Bağlantı veya bilgisayar izni değişti; işlem uygulanmadı.",null);}
        });});
        no.setOnClickListener(v->{removeApproval();answer(id,false,"Kullanıcı reddetti.",null);});
        try{WindowManager.LayoutParams p=new WindowManager.LayoutParams(-1,-2,WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,android.graphics.PixelFormat.TRANSLUCENT);p.gravity=Gravity.TOP;((WindowManager)getSystemService(WINDOW_SERVICE)).addView(approval,p);
            final LinearLayout shown=approval;
            main.postDelayed(()->{if(approval==shown){removeApproval();answer(id,false,"Telefon onayı zaman aşımı.",null);}},60000);
        }catch(Exception e){removeApproval();answer(id,false,"Telefon onayı gösterilemedi.",null);}
    }
    void removeApproval(){if(approval!=null){try{((WindowManager)getSystemService(WINDOW_SERVICE)).removeView(approval);}catch(Exception ignored){}approval=null;}}
    void walk(AccessibilityNodeInfo node,JSONArray items,int depth) throws Exception {
        if(node==null||depth>12||nodes.size()>=60||node.isPassword())return;
        if(node.isVisibleToUser()){
            String id="n"+nodes.size();nodes.put(id,AccessibilityNodeInfo.obtain(node));JSONObject item=new JSONObject();item.put("node",id);
            item.put("class",String.valueOf(node.getClassName()));item.put("clickable",node.isClickable());item.put("editable",node.isEditable());
            CharSequence label=node.getContentDescription();if(label==null&&!node.isEditable())label=node.getText();String text=label==null?"":label.toString();item.put("label",text.substring(0,Math.min(text.length(),160)));items.put(item);
        }
        for(int i=0;i<node.getChildCount()&&nodes.size()<60;i++){AccessibilityNodeInfo child=node.getChild(i);if(child!=null){walk(child,items,depth+1);child.recycle();}}
    }
    void execute(String id,JSONObject args){
        try{
            if(!getSharedPreferences("rei",0).getBoolean("phone_agent_enabled",false))throw new Exception();
            String action=args.optString("action");boolean ok=false;JSONObject payload=new JSONObject();
            if(action.equals("observe")){
                clearNodes();AccessibilityNodeInfo root=getRootInActiveWindow();if(root==null)throw new Exception();
                windowId=root.getWindowId();snapshot=java.util.UUID.randomUUID().toString();observedAt=System.currentTimeMillis();
                JSONArray list=new JSONArray();walk(root,list,0);payload.put("snapshot",snapshot);payload.put("package",String.valueOf(root.getPackageName()));payload.put("controls",list);root.recycle();ok=true;
            }else if(action.equals("back"))ok=performGlobalAction(GLOBAL_ACTION_BACK);
            else if(action.equals("home"))ok=performGlobalAction(GLOBAL_ACTION_HOME);
            else if(action.equals("recent"))ok=performGlobalAction(GLOBAL_ACTION_RECENTS);
            else if(action.equals("open_app")){
                String pkg=args.optString("package");if(!pkg.matches("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)+"))throw new Exception();
                Intent launch=getPackageManager().getLaunchIntentForPackage(pkg);if(launch==null)throw new Exception();launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);startActivity(launch);ok=true;
            }else{
                AccessibilityNodeInfo current=getRootInActiveWindow();boolean same=current!=null&&current.getWindowId()==windowId;if(current!=null)current.recycle();
                if(!same||System.currentTimeMillis()-observedAt>30000||!snapshot.equals(args.optString("snapshot")))throw new Exception();
                AccessibilityNodeInfo node=nodes.get(args.optString("node"));if(node==null||!node.refresh()||node.isPassword()||!node.isVisibleToUser())throw new Exception();
                if(action.equals("click"))ok=node.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                else if(action.equals("scroll"))ok=node.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD);
                else if(action.equals("set_text")&&node.isEditable()){
                    String text=args.optString("text");if(text.length()>2000)throw new Exception();Bundle b=new Bundle();b.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,text);ok=node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,b);
                }
                clearNodes();
            }
            answer(id,ok,ok?"İşlem uygulandı; sonuç ekranını yeniden gözlemle.":"Telefon işlemi uygulanamadı.",payload);
        }catch(Exception e){answer(id,false,"Ekran değişti, izin kapalı veya hedef geçersiz. Yeniden gözlemle.",null);}
    }
    void answer(String id,boolean ok,String message,JSONObject result){
        worker.execute(()->{try{JSONObject body=new JSONObject();body.put("ok",ok);body.put("message",message);if(result!=null)body.put("data",result);Api.request(this,"/phone/results/"+id,body,false);}catch(Exception ignored){}});
    }
}
