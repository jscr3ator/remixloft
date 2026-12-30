package com.remixloft.app

import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.annotation.OptIn
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C as M
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player as Media
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.MoreExecutors
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Keeps music going with the screen off, and gives the lock screen and headphones their controls. */
@OptIn(UnstableApi::class)
class PlayerService : MediaSessionService() {
    private var session: MediaSession? = null
    override fun onCreate() {
        super.onCreate()
        val player = ExoPlayer.Builder(this).setMediaSourceFactory(DefaultMediaSourceFactory(OkHttpDataSource.Factory(http)))
            .setAudioAttributes(AudioAttributes.Builder().setUsage(M.USAGE_MEDIA).setContentType(M.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
            .setHandleAudioBecomingNoisy(true).setWakeMode(M.WAKE_MODE_NETWORK).build()
        session = MediaSession.Builder(this, player).setSessionActivity(PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).build()
    }
    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo) = session
    override fun onTaskRemoved(rootIntent: Intent?) { if (session?.player?.playWhenReady != true) stopSelf() }
    override fun onDestroy() { session?.run { player.release(); release() }; session = null; super.onDestroy() }
}

/** The song that is playing, as the screens see it. */
object Player {
    var post by mutableStateOf<Post?>(null); private set
    var queue by mutableStateOf<List<Post>>(emptyList()); private set
    var playing by mutableStateOf(false); private set
    var time by mutableDoubleStateOf(0.0); private set
    var open by mutableStateOf(false)
    private var media: MediaController? = null
    private var later: (() -> Unit)? = null
    private var ticker: Job? = null
    private var counted = ""

    fun connect(context: Context) {
        if (media != null) return
        val f = MediaController.Builder(context, SessionToken(context, ComponentName(context, PlayerService::class.java))).buildAsync()
        f.addListener({
            media = runCatching { f.get() }.getOrNull()?.also { it.addListener(watch); restore(it) }
            later?.invoke(); later = null
        }, MoreExecutors.directExecutor())
    }
    /** Music keeps going after Android clears the app from memory, so pick up what's playing when it comes back. */
    private fun restore(m: MediaController) {
        if (post != null || later != null || m.mediaItemCount == 0) return
        queue = (0 until m.mediaItemCount).mapNotNull { i -> m.getMediaItemAt(i).mediaMetadata.extras?.getString("post")?.let { runCatching { json.decodeFromString(Post.serializer(), it) }.getOrNull() } }
        post = queue.find { it.id == m.currentMediaItem?.mediaId } ?: return
        time = m.currentPosition / 1000.0; if (m.currentPosition > 10_000) counted = post!!.id; watch.onIsPlayingChanged(m.isPlaying)
    }
    private val watch = object : Media.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            playing = isPlaying; ticker?.cancel()
            if (isPlaying) ticker = Session.scope.launch { while (true) { tick(); delay(200) } }
        }
        override fun onMediaItemTransition(item: MediaItem?, reason: Int) { queue.find { it.id == item?.mediaId }?.let { if (it.id != post?.id) { post = it; time = 0.0; counted = "" } } }
        override fun onPlaybackStateChanged(state: Int) { if (state == Media.STATE_ENDED) { playing = false; time = 0.0 } }
        override fun onPlayerError(error: PlaybackException) { toast("That track couldn't be played", true) }
    }
    private fun tick() {
        val m = media ?: return; val p = post ?: return
        time = m.currentPosition / 1000.0
        // A play counts after ten seconds, or half of something shorter, the same as the site.
        if (counted != p.id && time > minOf(10.0, p.duration / 2)) { counted = p.id; Session.scope.launch { runCatching { act("/posts/${p.id}/play") } } }
    }
    fun play(p: Post, list: List<Post> = listOf(p), at: Double = 0.0) {
        val m = media ?: run { later = { play(p, list, at) }; return }
        val songs = if (list.any { it.id == p.id }) list.distinctBy { it.id } else listOf(p)
        if (post?.id != p.id || m.mediaItemCount == 0) {
            queue = songs; post = p; counted = ""; time = at
            m.setMediaItems(songs.map { s -> MediaItem.Builder().setMediaId(s.id).setUri(assetUrl(s.audio_id)).setMediaMetadata(MediaMetadata.Builder().setTitle(s.title).setArtist(s.display_name).setExtras(android.os.Bundle().apply { putString("post", json.encodeToString(Post.serializer(), s)) }).apply { s.cover_id?.let { setArtworkUri(Uri.parse(assetUrl(it))) } }.build()).build() }, songs.indexOfFirst { it.id == p.id }, (at * 1000).toLong())
            m.prepare()
        } else if (at > 0 || m.playbackState == Media.STATE_ENDED) { m.seekTo((at * 1000).toLong()); time = at }
        if (m.playbackState == Media.STATE_IDLE) m.prepare()
        m.play()
    }
    fun toggle(p: Post, list: List<Post> = listOf(p)) { if (post?.id == p.id && playing) media?.pause() else play(p, list) }
    fun pause() { media?.pause() }
    fun next() { media?.seekToNextMediaItem() }
    fun previous() { media?.seekToPrevious() }
    val hasNext get() = queue.size > 1 && queue.lastOrNull()?.id != post?.id
    fun stop() { media?.run { stop(); clearMediaItems() }; post = null; queue = emptyList(); open = false; playing = false; time = 0.0 }
    /** Keeps the playing song's details fresh after a like or an edit. */
    fun update(p: Post) { if (post?.id == p.id) post = p; queue = queue.map { if (it.id == p.id) p else it } }
}
