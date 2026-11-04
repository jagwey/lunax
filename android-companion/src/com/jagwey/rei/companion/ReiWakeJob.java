package com.jagwey.rei.companion;

import android.app.job.JobService;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.content.Context;
import android.content.ComponentName;

public class ReiWakeJob extends JobService {
    static final int ID=43901;
    static boolean schedule(Context context){
        try{
        JobInfo job=new JobInfo.Builder(ID,new ComponentName(context,ReiWakeJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true)
            .setPeriodic(15*60*1000L).build();
        return context.getSystemService(JobScheduler.class).schedule(job)==JobScheduler.RESULT_SUCCESS;
        }catch(RuntimeException e){return false;}
    }
    static void cancel(Context context){context.getSystemService(JobScheduler.class).cancel(ID);}
    @Override public boolean onStartJob(JobParameters params){
        new Thread(()->{Notifier.check(this);jobFinished(params,false);},"REI-Background-Check").start();return true;
    }
    @Override public boolean onStopJob(JobParameters params){return false;}
}
