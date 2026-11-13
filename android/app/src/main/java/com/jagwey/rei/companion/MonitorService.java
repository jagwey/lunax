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
            .setContentText("USB veya güvenli kablosuz bağlantıda önemli görevleri izler.").setContentIntent(open()).setOngoing(true).setShowWhen(false).build();
        if(Build.VERSION.SDK_INT>=29)startForeground(1,ongoing,ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);else startForeground(1,ongoing);
        timer=Executors.newSingleThreadScheduledExecutor();timer.scheduleWithFixedDelay(this::check,2,15,TimeUnit.SECONDS);
    }
    void check(){Notifier.check(this);}
    @Override public int onStartCommand(Intent intent,int flags,int id){return START_NOT_STICKY;}
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public void onDestroy(){if(timer!=null)timer.shutdownNow();super.onDestroy();}
    @Override public void onTimeout(int startId,int foregroundServiceType){stopSelf();}
}
