package com.remixloft.app

import android.app.Application
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import coil.ImageLoader
import coil.ImageLoaderFactory

class App : Application(), ImageLoaderFactory {
    override fun onCreate() { super.onCreate(); Look.theme = getSharedPreferences("look", 0).getString("theme", "dark")!! }
    override fun newImageLoader() = ImageLoader.Builder(this).okHttpClient { http }.crossfade(150).build()
}
/** Opens a screen by its route: `go("track/$id")`, `go("user/$name")`, `go("studio/new")`. The full list is in [Root]. */
val LocalGo = staticCompositionLocalOf<(String) -> Unit> { {} }

class MainActivity : ComponentActivity() {
    private var link by mutableStateOf<String?>(null)
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) link = intent.data?.let(::routeOf)
        StudioHost.preload(applicationContext)
        Player.connect(applicationContext)
        setContent { Bars(); AppTheme { Root(link) { link = null } } }
    }
    /** Clock and battery icons that stay readable when the theme changes. */
    @Composable private fun Bars() { val dark = if (Look.theme == "") androidx.compose.foundation.isSystemInDarkTheme() else Look.theme != "light"; val none = android.graphics.Color.TRANSPARENT
        DisposableEffect(dark) { val s = if (dark) SystemBarStyle.dark(none) else SystemBarStyle.light(none, none); enableEdgeToEdge(s, s); onDispose {} } }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); intent.data?.let { link = routeOf(it) } }
    override fun onStart() { super.onStart(); attempt { Session.refresh() } }
}
/** Turns a remixloft.com address into one of the app's routes, or null when it isn't one. Other apps can send anything here. */
fun routeOf(u: Uri): String? {
    val home = Uri.parse(SITE); if (u.scheme != home.scheme || u.host != home.host) return null
    val s = u.pathSegments.filter { it.isNotBlank() }; if (s.isEmpty()) return null
    val a = s[0]; val b = s.getOrNull(1)?.let(Uri::encode); val code = u.fragment.orEmpty()
    return when {
        a.startsWith("@") -> if (a.length > 1) "user/${Uri.encode(a.drop(1))}" else null
        a == "confirm" || a == "reset" -> if (code.isNotEmpty()) "email/$a/${Uri.encode(code)}" else null
        a in setOf("promise", "terms", "privacy", "copyright", "rules") -> "doc/$a"
        a == "studio" -> when (s.size) { 1 -> "studio/new"; 2 -> "studio/$b"; 3 -> "studio/$b/${Uri.encode(s[2])}"; else -> null }
        a == "groups" && b != null -> "group/$b"
        a == "track" || a == "album" || a == "messages" && b != null -> b?.let { "$a/$it" }
        a in setOf("search", "library", "groups", "messages", "notifications", "settings", "tools", "support", "admin", "credits") -> a
        else -> null
    }
}

private val Tabs = listOf(Triple("home", "Listen", R.drawable.i_headphones), Triple("search", "Search", R.drawable.i_search), Triple("studio", "Create", R.drawable.i_plus), Triple("library", "Projects", R.drawable.i_layers), Triple("groups", "Groups", R.drawable.i_users))

@Composable fun Root(link: String?, onLink: () -> Unit) {
    val nav = rememberNavController(); val at = nav.currentBackStackEntryAsState().value?.destination?.route; val studio = at?.startsWith("studio") == true || at == "tools"
    val go: (String) -> Unit = { to -> if (Tabs.any { it.first == to }) nav.navigate(to) { popUpTo(nav.graph.findStartDestination().id) { saveState = true }; launchSingleTop = true; restoreState = true } else nav.navigate(to) { launchSingleTop = true } }
    val back: () -> Unit = { if (!nav.popBackStack()) go("home") }
    LaunchedEffect(link) { if (link != null) { go(link); onLink() } }
    LaunchedEffect(studio) { if (studio) { Player.pause(); Player.open = false } }
    CompositionLocalProvider(LocalGo provides go) {
        Box(Modifier.fillMaxSize().background(C.ground)) {
            Column(Modifier.fillMaxSize()) {
                Box(Modifier.weight(1f).then(if (studio) Modifier else Modifier.statusBarsPadding())) {
                    NavHost(nav, "home", Modifier.fillMaxSize(), enterTransition = { fadeIn(tween(140)) }, exitTransition = { fadeOut(tween(90)) }) {
                        composable("home") { HomeScreen() }
                        composable("search") { SearchScreen() }
                        composable("library") { LibraryScreen() }
                        composable("groups") { GroupsScreen() }
                        composable("track/{id}") { TrackScreen(it.arguments!!.getString("id")!!, back) }
                        composable("album/{id}") { AlbumScreen(it.arguments!!.getString("id")!!, back) }
                        composable("user/{name}") { ProfileScreen(it.arguments!!.getString("name")!!, back) }
                        composable("user/{name}/{kind}") { FollowScreen(it.arguments!!.getString("name")!!, it.arguments!!.getString("kind")!!, back) }
                        composable("group/{slug}") { GroupScreen(it.arguments!!.getString("slug")!!, back) }
                        composable("messages") { MessagesScreen(back) }
                        composable("messages/{name}") { ChatScreen(it.arguments!!.getString("name")!!, back) }
                        composable("notifications") { NotificationsScreen(back) }
                        composable("settings") { SettingsScreen(back) }
                        composable("doc/{id}") { DocScreen(it.arguments!!.getString("id")!!, back) }
                        composable("credits") { CreditsScreen(back) }
                        composable("support") { SupportScreen(back) }
                        composable("admin") { AdminScreen(back) }
                        composable("email/{kind}/{code}") { EmailLinkScreen(it.arguments!!.getString("kind")!!, it.arguments!!.getString("code")!!, back) }
                        composable("tools") { StudioScreen("/tools", back) }
                        composable("studio/{a}") { StudioScreen("/studio/${it.arguments!!.getString("a")}", back) }
                        composable("studio/{a}/{b}") { StudioScreen("/studio/${it.arguments!!.getString("a")}/${it.arguments!!.getString("b")}", back) }
                    }
                }
                if (!studio && !WindowInsets.isImeVisible()) { MiniPlayer(Modifier.padding(bottom = 6.dp)); Bar(at, go) }
            }
            AnimatedVisibility(Player.open && Player.post != null, enter = slideInVertically(tween(240)) { it }, exit = slideOutVertically(tween(200)) { it }) { NowPlaying() }
            if (Session.askAuth) AuthSheet()
            Toasts(Modifier.align(Alignment.BottomCenter).navigationBarsPadding().imePadding().padding(bottom = if (Player.post != null && !studio) 142.dp else 76.dp))
        }
    }
}
@Composable private fun WindowInsets.Companion.isImeVisible() = ime.getBottom(androidx.compose.ui.platform.LocalDensity.current) > 0

@Composable private fun Bar(at: String?, go: (String) -> Unit) = Column(Modifier.background(C.ground)) {
    Row(Modifier.fillMaxWidth().navigationBarsPadding().height(60.dp), verticalAlignment = Alignment.CenterVertically) {
        Tabs.forEach { (to, name, icon) -> val on = at == to
            Column(Modifier.weight(1f).fillMaxHeight().clickable(role = Role.Tab) { go(if (to == "studio") "studio/new" else to) }, Arrangement.Center, Alignment.CenterHorizontally) {
                if (to == "studio") Box(Modifier.size(width = 46.dp, height = 40.dp).clip(Round8).background(C.solid), Alignment.Center) { Ico(icon, "New project", 24.dp, C.onSolid) }
                else { Ico(icon, null, 23.dp, if (on) C.ink else C.mute); Spacer(Modifier.height(3.dp)); Txt(name, T.small.copy(fontSize = 11.5.sp, lineHeight = 14.sp, fontWeight = FontWeight(if (on) 560 else 500)), if (on) C.ink else C.mute) }
            } }
    }
}
