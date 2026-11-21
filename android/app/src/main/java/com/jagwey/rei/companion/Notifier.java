package com.jagwey.rei.companion;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import org.json.JSONObject;
import org.json.JSONArray;

final class Notifier {
    static synchronized void check(Context context){
        try{
            SharedPreferences pref=context.getSharedPreferences("rei",0);
            if(!pref.getBoolean("notifications_enabled",false))return;
            JSONObject result=Api.request(context,"/rei/state",null,false);
            String mode=result.optString("state");
            NotificationManager manager=context.getSystemService(NotificationManager.class);
            manager.createNotificationChannel(new NotificationChannel("rei_important","Lunax",NotificationManager.IMPORTANCE_HIGH));
            if(!mode.equals(pref.getString("last_mode","")) && (mode.equals("alert")||mode.equals("speaking"))){
                PendingIntent open=PendingIntent.getActivity(context,0,new Intent(context,MainActivity.class),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
                Notification notification=new Notification.Builder(context,"rei_important").setSmallIcon(android.R.drawable.ic_dialog_info)
                  .setContentTitle("Lunax").setContentText(mode.equals("alert")?"Uyari":"Lunax konusuyor").setContentIntent(open).setAutoCancel(true).build();
                manager.notify(120,notification);
            }
            pref.edit().putString("last_mode",mode).apply();
        }catch(Exception ignored){/* No message for an unchanged or unreachable connection. */}
    }
}
