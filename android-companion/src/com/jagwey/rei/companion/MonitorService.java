package com.jagwey.rei.companion;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

public class MonitorService extends Service {
    ScheduledExecutorService timer;
    PendingIntent open(){return PendingIntent.getActivity(this,0,new Intent(this,MainActivity.class),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);}
    @Override public void onCreate(){super.onCreate();
        NotificationManager manager=getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel("rei_watch","REI bağlantı izleme",NotificationManager.IMPORTANCE_MIN));
        manager.createNotificationChannel(new NotificationChannel("rei_important","Önemli REI görevleri",NotificationManager.IMPORTANCE_HIGH));
        Notification ongoing=new Notification.Builder(this,"rei_watch").setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("REI bildirimleri açık")
            .setContentText("USB bağlıyken yalnızca görev sonucu veya hata için uyarır.").setContentIntent(open()).setOngoing(true).setShowWhen(false).build();
        if(Build.VERSION.SDK_INT>=29)startForeground(1,ongoing,ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);else startForeground(1,ongoing);
        timer=Executors.newSingleThreadScheduledExecutor();timer.scheduleWithFixedDelay(this::check,2,15,TimeUnit.SECONDS);
    }
    void check(){try{
        SharedPreferences pref=getSharedPreferences("rei",0);long cursor=pref.getLong("cursor",0);
        JSONObject result=Api.request(this,"/events?after="+cursor,null,false);String session=result.optString("session");
        if(!session.equals(pref.getString("session",""))){cursor=0;result=Api.request(this,"/events?after=0",null,false);}
        JSONArray events=result.optJSONArray("events");
        if(events!=null)for(int i=0;i<events.length();i++){
            JSONObject event=events.getJSONObject(i);String kind=event.optString("kind");
            if(kind.equals("completed")||kind.equals("failed")||kind.equals("approval_required")||kind.startsWith("agent_")){
                Notification notification=new Notification.Builder(this,"rei_important").setSmallIcon(android.R.drawable.ic_dialog_info)
                    .setContentTitle(kind.equals("failed")||kind.equals("agent_failed")||kind.equals("agent_timed_out")||kind.equals("agent_unverified")?"REI · görevini kontrol et":kind.equals("approval_required")?"REI · onayın gerekiyor":"REI · görev bilgisi hazır").setContentText(event.optString("text"))
                    .setContentIntent(open()).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE).build();
                getSystemService(NotificationManager.class).notify((int)(100+event.optLong("id")),notification);
            }
        }
        pref.edit().putLong("cursor",result.optLong("cursor",cursor)).putString("session",session).apply();
    }catch(Exception ignored){/* Unchanged/offline state stays quiet. */}}
    @Override public int onStartCommand(Intent intent,int flags,int id){return START_NOT_STICKY;}
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public void onDestroy(){if(timer!=null)timer.shutdownNow();super.onDestroy();}
    @Override public void onTimeout(int startId,int foregroundServiceType){stopSelf();}
}
