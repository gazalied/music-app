package id.gazalied.music;

import android.Manifest;
import android.app.Activity;
import android.content.ContentUris;
import android.content.pm.PackageManager;
import android.database.ContentObserver;
import android.database.Cursor;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.MediaMetadataRetriever;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.provider.MediaStore;
import android.util.LruCache;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.util.Collections;
import java.util.Map;
import java.util.HashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final int PERMISSION = 80;
    private static final String AUDIO = "android.permission.READ_MEDIA_AUDIO";
    private final Handler ui = new Handler();
    private final ExecutorService scans = Executors.newSingleThreadExecutor();
    private volatile Map<String,Uri> tracks = Collections.emptyMap();
    private volatile String library = "{\"revision\":0,\"status\":\"permission\",\"tracks\":[]}";
    private volatile int revision;
    private volatile boolean scanning, scanAgain;
    private volatile String playback = "{\"token\":0,\"status\":\"idle\",\"position\":0,\"duration\":0}";
    private final LruCache<String,byte[]> covers = new LruCache<String,byte[]>(12 * 1024 * 1024) {
        @Override protected int sizeOf(String key, byte[] value) { return value.length; }
    };
    private WebView web;
    private MediaPlayer player;
    private int token, pendingSeek;
    private boolean prepared, autoPlay, ended;
    private String playerStatus = "idle";
    private ContentObserver observer;
    private final Runnable updatePlayer = new Runnable() {
        @Override public void run() { publishPlayer(); ui.postDelayed(this, 250); }
    };
    private final Runnable delayedScan = () -> scan();
    private boolean permission() {
        return checkSelfPermission(Build.VERSION.SDK_INT >= 33 ? AUDIO : Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }
    private Uri collection() {
        return Build.VERSION.SDK_INT >= 29 ? MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL) : MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(9,9,9)); getWindow().setNavigationBarColor(Color.rgb(9,9,9));
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(9,9,9));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setBlockNetworkLoads(true);
        web.addJavascriptInterface(new MusicBridge(), "AndroidMusic");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri url=req.getUrl();
                if (!"https".equals(url.getScheme()) || !HOST.equals(url.getHost())) return response("text/plain", new byte[0]);
                String path=url.getPath();
                if (path==null) return response("text/plain", new byte[0]);
                if (path.startsWith("/cover/")) return cover(path.substring(7));
                if (path.equals("/")) path="/index.html";
                if (path.contains("..")) return response("text/plain", new byte[0]);
                try {
                    InputStream stream=getAssets().open(path.substring(1));
                    String mime=path.endsWith(".mjs") ? "text/javascript" : path.endsWith(".webmanifest") ? "application/manifest+json" :
                        path.endsWith(".css") ? "text/css" : path.endsWith(".html") ? "text/html" : path.endsWith(".ttf") ? "font/ttf" :
                        MimeTypeMap.getSingleton().getMimeTypeFromExtension(path.substring(path.lastIndexOf('.')+1));
                    return new WebResourceResponse(mime==null?"application/octet-stream":mime,null,stream);
                } catch(Exception e) { return response("text/plain", new byte[0]); }
            }
        });
        setContentView(web);
        web.loadUrl("https://"+HOST+"/index.html");
        observer = new ContentObserver(ui) {
            @Override public void onChange(boolean self) { ui.removeCallbacks(delayedScan); ui.postDelayed(delayedScan,500); }
        };
        try { getContentResolver().registerContentObserver(collection(),true,observer); }catch(Exception ignored){}
        ui.post(updatePlayer);
        if(permission()) scan(); else requestAudio();
    }
    private void requestAudio() {
        if(permission()) { scan(); return; }
        requestPermissions(new String[]{Build.VERSION.SDK_INT>=33?AUDIO:Manifest.permission.READ_EXTERNAL_STORAGE},PERMISSION);
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] grants) {
        super.onRequestPermissionsResult(request,permissions,grants);
        if(request==PERMISSION && permission()) scan(); else if(request==PERMISSION) setLibrary("denied",new JSONArray());
    }
    @Override public void onResume() { super.onResume(); if(permission()) scan(); else { tracks=Collections.emptyMap(); covers.evictAll(); releasePlayer(); setLibrary("permission",new JSONArray()); } }
    private synchronized void setLibrary(String status, JSONArray list) {
        try { library=new JSONObject().put("revision",++revision).put("status",status).put("tracks",list).toString(); }catch(Exception ignored){}
    }
    private static String value(Cursor c,int i,String fallback) {
        String v=c.isNull(i)?null:c.getString(i); return v==null||v.trim().isEmpty()||"<unknown>".equals(v)?fallback:v;
    }
    private void scan() {
        if(!permission()) {setLibrary("denied",new JSONArray());return;}
        if(scanning){scanAgain=true;return;}
        scanning=true;
        scans.submit(()->{
            JSONArray list=new JSONArray(); HashMap<String,Uri> next=new HashMap<>();
            try(Cursor c=getContentResolver().query(collection(),new String[]{
                    MediaStore.Audio.Media._ID,MediaStore.Audio.Media.DISPLAY_NAME,MediaStore.Audio.Media.TITLE,MediaStore.Audio.Media.ARTIST,
                    MediaStore.Audio.Media.ALBUM,MediaStore.Audio.Media.TRACK,MediaStore.Audio.Media.DURATION,MediaStore.Audio.Media.DATE_ADDED,Build.VERSION.SDK_INT>=29?"volume_name":MediaStore.Audio.Media._ID
                },null,null,MediaStore.Audio.Media.TITLE+" COLLATE NOCASE ASC")) {
                if(c==null) throw new IllegalStateException("Media provider unavailable");
                // Do not filter IS_MUSIC: this is the entire indexed shared audio collection.
                while(c.moveToNext()) {
                    long n=c.getLong(0);String volume=Build.VERSION.SDK_INT>=29?value(c,8,MediaStore.VOLUME_EXTERNAL):"external";
                    String id=volume+":"+n; Uri base=Build.VERSION.SDK_INT>=29?MediaStore.Audio.Media.getContentUri(volume):collection();
                    Uri uri=ContentUris.withAppendedId(base,n);next.put(id,uri);
                    String filename=value(c,1,"Audio "+id), fallback=filename.replaceFirst("\\.[^.]+$","");
                    list.put(new JSONObject().put("id",id).put("name",filename).put("title",value(c,2,fallback))
                        .put("artist",value(c,3,"Unknown artist")).put("album",value(c,4,"Unknown album"))
                        .put("track",c.getInt(5)%1000).put("duration",Math.max(0,c.getLong(6))/1000.0)
                        .put("added",c.getLong(7)*1000L).put("coverUrl","https://"+HOST+"/cover/"+id));
                }
                tracks=Collections.unmodifiableMap(next);setLibrary("ready",list);
            }catch(Exception e){setLibrary("error",new JSONArray());}
            finally{ui.post(()->{scanning=false;if(scanAgain){scanAgain=false;scan();}});}
        });
    }
    private static WebResourceResponse response(String mime,byte[] data) {
        return new WebResourceResponse(mime,null,new ByteArrayInputStream(data));
    }
    private WebResourceResponse cover(String key) {
        if(!permission() || !tracks.containsKey(key))return response("image/jpeg",new byte[0]);
        byte[] data=covers.get(key);
        if(data==null) {
            MediaMetadataRetriever r=new MediaMetadataRetriever();
            try { r.setDataSource(this,tracks.get(key)); data=r.getEmbeddedPicture(); }catch(Exception ignored){}
            finally { try{r.release();}catch(Exception ignored){} }
            if(data==null||data.length>4*1024*1024)data=new byte[0];
            covers.put(key,data);
        }
        String mime=data.length>=8&&data[0]==(byte)0x89&&data[1]==80?"image/png":"image/jpeg";
        return response(mime,data);
    }
    private void releasePlayer() {
        if(player!=null)try{player.release();}catch(Exception ignored){} player=null;prepared=false;ended=false;playerStatus="idle";
    }
    private void prepare(String id, int start, boolean autoplay) {
        releasePlayer();token++;pendingSeek=Math.max(0,start);autoPlay=autoplay;
        if(!permission()||!tracks.containsKey(id)){playerStatus="error";publishPlayer();return;}
        try {
            MediaPlayer mp=new MediaPlayer();player=mp;playerStatus="loading";
            mp.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
            mp.setDataSource(this,tracks.get(id));
            mp.setOnPreparedListener(p->{if(player!=p)return;prepared=true;playerStatus="paused";if(pendingSeek>0)p.seekTo(Math.min(pendingSeek,p.getDuration()));if(autoPlay)resume();publishPlayer();});
            mp.setOnCompletionListener(p->{if(player!=p)return;playerStatus="ended";ended=true;publishPlayer();});
            mp.setOnErrorListener((p,w,e)->{if(player==p){playerStatus="error";prepared=false;publishPlayer();}return true;});
            mp.prepareAsync();
        }catch(Exception e){releasePlayer();playerStatus="error";}
        publishPlayer();
    }
    private void resume(){autoPlay=true;if(prepared&&player!=null)try{if(ended){player.seekTo(0);ended=false;}player.start();playerStatus="playing";}catch(Exception e){playerStatus="error";}publishPlayer();}
    private void pause(){autoPlay=false;if(prepared&&player!=null)try{if(player.isPlaying())player.pause();playerStatus="paused";}catch(Exception ignored){}publishPlayer();}
    private void seek(int ms){pendingSeek=Math.max(0,ms);if(prepared&&player!=null)try{player.seekTo(Math.min(pendingSeek,player.getDuration()));ended=false;if("ended".equals(playerStatus))playerStatus="paused";}catch(Exception ignored){}publishPlayer();}
    private void publishPlayer() {
        int at=0,d=0;
        if(player!=null&&prepared)try{at=player.getCurrentPosition();d=player.getDuration();}catch(Exception ignored){}
        try{playback=new JSONObject().put("token",token).put("status",playerStatus).put("position",at/1000.0).put("duration",d/1000.0).toString();}catch(Exception ignored){}
    }
    public final class MusicBridge {
        @JavascriptInterface public String getLibrary(){return library;}
        @JavascriptInterface public int getRevision(){return revision;}
        @JavascriptInterface public void scan(){ui.post(()->{if(permission())MainActivity.this.scan();else requestAudio();});}
        @JavascriptInterface public String getPlayback(){return playback;}
        @JavascriptInterface public void load(String id,int ms,boolean play){ui.post(()->prepare(id,ms,play));}
        @JavascriptInterface public void resume(){ui.post(()->MainActivity.this.resume());}
        @JavascriptInterface public void pause(){ui.post(()->MainActivity.this.pause());}
        @JavascriptInterface public void seek(int ms){ui.post(()->MainActivity.this.seek(ms));}
    }
    @Override protected void onDestroy(){
        ui.removeCallbacks(updatePlayer);ui.removeCallbacks(delayedScan);if(observer!=null)try{getContentResolver().unregisterContentObserver(observer);}catch(Exception ignored){}
        scans.shutdownNow();releasePlayer();if(web!=null){web.removeJavascriptInterface("AndroidMusic");web.destroy();}super.onDestroy();
    }
}
