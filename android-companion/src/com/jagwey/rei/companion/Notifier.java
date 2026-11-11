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
            long cursor=pref.getLong("cursor",0);
            JSONObject result=Api.request(context,"/events?after="+cursor,null,false);String session=result.optString("session");
            if(!session.equals(pref.getString("session",""))){cursor=0;result=Api.request(context,"/events?after=0",null,false);}
            JSONArray events=result.optJSONArray("events");
            NotificationManager manager=context.getSystemService(NotificationManager.class);
            manager.createNotificationChannel(new NotificationChannel("rei_important","Önemli REI görevleri",NotificationManager.IMPORTANCE_HIGH));
            if(events!=null)for(int i=0;i<events.length();i++){
                if(!pref.getBoolean("notifications_enabled",false))return;
                JSONObject event=events.getJSONObject(i);String kind=event.optString("kind");
                if(kind.equals("completed")||kind.equals("failed")||kind.equals("approval_required")||kind.equals("focus_alert")||kind.startsWith("agent_")){
                    PendingIntent open=PendingIntent.getActivity(context,0,new Intent(context,MainActivity.class),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
                    boolean issue=kind.equals("failed")||kind.equals("agent_failed")||kind.equals("agent_timed_out")||kind.equals("agent_unverified");
                    Notification notification=new Notification.Builder(context,"rei_important").setSmallIcon(android.R.drawable.ic_dialog_info)
                      .setContentTitle(kind.equals("focus_alert")?"REI · odak modu":issue?"REI · görevini kontrol et":kind.equals("approval_required")?"REI · onayın gerekiyor":"REI · görev bilgisi hazır")
                      .setContentText(event.optString("text")).setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(true)
                      .setVisibility(Notification.VISIBILITY_PRIVATE).build();
                    manager.notify((int)(100+event.optLong("id")),notification);
                }
            }
            pref.edit().putLong("cursor",result.optLong("cursor",cursor)).putString("session",session).apply();
        }catch(Exception ignored){/* No message for an unchanged or unreachable connection. */}
    }
}
