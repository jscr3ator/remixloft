package com.remixloft.app

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import kotlinx.serialization.Serializable

@Serializable private data class SlugBox(val slug: String = "")
@Serializable private data class OkBox(val ok: Boolean = false, val status: String = "")
@Serializable private data class GroupPage(
    val group: Group? = null, val members: List<Person> = emptyList(), val posts: List<Post> = emptyList(), val next: Int? = null,
)
@Serializable private data class DmThread(
    val username: String = "", val display_name: String = "", val avatar_id: String? = null, val body: String = "",
    val created_at: Long = 0, @Serializable(Flag::class) val mine: Boolean = false, val unread: Int = 0,
)
@Serializable private data class ChatMsg(
    val id: String = "", val body: String = "", val created_at: Long = 0, @Serializable(Flag::class) val mine: Boolean = false,
)
@Serializable private data class ChatBox(val user: Person? = null, val messages: List<ChatMsg> = emptyList())
@Serializable private data class Note(
    val id: String = "", val type: String = "", val ref: String = "", val text: String = "",
    @Serializable(Flag::class) val read: Boolean = false, val created_at: Long = 0,
    val username: String = "", val display_name: String = "", val avatar_id: String? = null,
)

// ---- Groups ----
@Composable fun GroupsScreen() {
    val go = LocalGo.current
    val l = rememberLoaded("groups") { get<List<Group>>("/groups") }
    var open by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 16.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
            Txt("Groups", T.title, modifier = Modifier.weight(1f))
            Btn("Start a group", solid = true) { if (signedIn()) open = true }
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            Show(l) { groups ->
                if (groups.isEmpty()) Empty("No groups yet") {
                    Btn("Start the first one") { if (signedIn()) open = true }
                } else LazyColumn(Modifier.fillMaxSize()) {
                    items(groups, key = { it.id }) { g ->
                        Row(
                            Modifier.fillMaxWidth().clickable { go("group/${Uri.encode(g.slug)}") }.padding(horizontal = 16.dp, vertical = 10.dp),
                            Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
                        ) {
                            Box(Modifier.size(44.dp).clip(Round8).background(C.raise), Alignment.Center) {
                                Txt(g.name.take(1).uppercase(), T.strong, C.soft)
                            }
                            Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
                                Txt(g.name, T.strong, C.ink, lines = 1)
                                Txt(
                                    listOf(if (g.kind == "band") "Band" else "Community", count(g.members, "member"), if (g.joined) "Joined" else "")
                                        .filter { it.isNotEmpty() }.joinToString(" · "),
                                    T.small, C.mute, lines = 1,
                                )
                                if (g.about.isNotEmpty()) Txt(g.about, T.small, C.soft, lines = 2)
                            }
                        }
                    }
                    item { Spacer(Modifier.height(16.dp)) }
                }
            }
        }
    }
    if (open) CreateGroupSheet({ open = false }) { slug -> open = false; go("group/${Uri.encode(slug)}") }
}

@Composable private fun CreateGroupSheet(onClose: () -> Unit, onCreated: (String) -> Unit) {
    var name by remember { mutableStateOf("") }
    var kind by remember { mutableStateOf("community") }
    var about by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    Sheet("Start a group", onClose) {
        Field("Name", name, { name = it }, max = 50, caps = true)
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Txt("Type", T.small, C.soft)
            Line("Community", sub = "Anyone can join", end = { if (kind == "community") Ico(R.drawable.i_check, "Selected", 20.dp, C.lit) }) { kind = "community" }
            Line("Band", sub = "You invite members", end = { if (kind == "band") Ico(R.drawable.i_check, "Selected", 20.dp, C.lit) }) { kind = "band" }
        }
        Field("About", about, { about = it }, lines = 3, max = 500, caps = true)
        Btn("Create", Modifier.fillMaxWidth(), solid = true, busy = busy, enabled = name.trim().length >= 3 && !busy) {
            busy = true
            attempt({ busy = false }) {
                val r = send<SlugBox>("/groups", "name" to name.trim(), "about" to about.trim(), "kind" to kind)
                onCreated(r.slug)
            }
        }
    }
}

@Composable fun GroupScreen(slug: String, onBack: () -> Unit) {
    val go = LocalGo.current
    val me = Session.me
    val l = rememberLoaded(slug) { get<GroupPage>("/groups/${Uri.encode(slug)}?offset=0") }
    var extra by remember(slug) { mutableStateOf<List<Post>>(emptyList()) }
    var next by remember(slug) { mutableStateOf<Int?>(null) }
    LaunchedEffect(l.data) { l.data?.let { d -> extra = emptyList(); next = d.next } }

    Column(Modifier.fillMaxSize()) {
        TopBar(l.data?.group?.name ?: "", onBack)
        Box(Modifier.weight(1f).fillMaxWidth()) {
            Show(l) { d ->
                val g = d.group
                if (g == null) Empty("Group not found") else {
                    val owner = me != null && me.id == g.owner_id
                    val posts = remember(d.posts, extra) { (d.posts + extra).distinctBy { it.id } }
                    var busy by remember(g.id) { mutableStateOf<String?>(null) }
                    var addName by remember(g.id) { mutableStateOf("") }
                    var moreBusy by remember(g.id) { mutableStateOf(false) }
                    var confirmDelete by remember(g.id) { mutableStateOf(false) }
                    var confirmLeave by remember(g.id) { mutableStateOf(false) }
                    var confirmRemove by remember(g.id) { mutableStateOf<Person?>(null) }

                    fun join() {
                        if (!signedIn() || busy != null) return
                        busy = "join"
                        attempt({ busy = null }) {
                            send<OkBox>("/groups/${Uri.encode(slug)}/members")
                            l.load()
                            if (l.error.isNotEmpty()) toast(l.error, true)
                        }
                    }
                    fun add() {
                        val u = addName.trim().trimStart('@')
                        if (u.isEmpty() || busy != null) return
                        busy = "add"
                        attempt({ busy = null }) {
                            val r = send<OkBox>("/groups/${Uri.encode(slug)}/members", "username" to u)
                            addName = ""
                            toast(if (r.status == "member") "Already a member" else "Added")
                            l.load()
                            if (l.error.isNotEmpty()) toast(l.error, true)
                        }
                    }
                    fun remove(id: String, end: Boolean) {
                        if (busy != null) return
                        busy = if (end) "delete" else if (id == me?.id) "leave" else id
                        attempt({ busy = null }) {
                            act("/groups/${Uri.encode(slug)}/members/${Uri.encode(id)}", method = "DELETE")
                            if (end) onBack() else {
                                l.load()
                                if (l.error.isNotEmpty()) toast(l.error, true)
                            }
                        }
                    }

                    LazyColumn(Modifier.fillMaxSize()) {
                        item(key = "head") {
                            Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Txt("${if (g.kind == "band") "Band" else "Community"} · ${count(d.members.size, "member")}", T.small, C.mute)
                                if (g.about.isNotEmpty()) Txt(g.about, T.body, C.soft)
                                if (owner || g.joined || g.kind == "community") {
                                    Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        if (owner) Btn("Delete group", bad = true, busy = busy == "delete", enabled = busy == null) { confirmDelete = true }
                                        else if (g.joined) Btn("Leave", busy = busy == "leave", enabled = busy == null) { confirmLeave = true }
                                        else if (g.kind == "community") Btn("Join", solid = true, busy = busy == "join", enabled = busy == null) { join() }
                                    }
                                }
                            }
                        }
                        if (posts.isEmpty()) item(key = "empty") {
                            Empty("No tracks here yet") { if (g.joined) Btn("Post a track") { go("library") } }
                        } else items(posts, key = { "post-${it.id}" }) { p -> SongRow(p, posts, onGone = { l.reload() }) }
                        if (next != null) item(key = "more") {
                            Box(Modifier.fillMaxWidth().padding(16.dp), Alignment.Center) {
                                Btn("Show more", busy = moreBusy) {
                                    val at = next ?: return@Btn
                                    moreBusy = true
                                    attempt({ moreBusy = false }) {
                                        val p = get<GroupPage>("/groups/${Uri.encode(slug)}?offset=$at")
                                        extra = (extra + p.posts).distinctBy { it.id }
                                        next = p.next
                                    }
                                }
                            }
                        }
                        item(key = "members-head") { Section("Members") }
                        if (owner) item(key = "add") {
                            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
                                Field("", addName, { addName = it }, Modifier.weight(1f), hint = "Add someone by username", max = 24, action = ImeAction.Send, onDone = { add() })
                                Btn("Add", solid = true, busy = busy == "add", enabled = addName.isNotBlank() && busy == null) { add() }
                            }
                        }
                        items(d.members, key = { "member-${it.id}" }) { m ->
                            PersonRow(m, onOpen = { go("user/${Uri.encode(m.username)}") }, end = {
                                if (owner && m.id != me?.id) Btn("Remove", busy = busy == m.id, enabled = busy == null) { confirmRemove = m }
                            })
                        }
                        item(key = "tail") { Spacer(Modifier.height(24.dp)) }
                    }

                    if (confirmDelete) Confirm("Delete ${g.name}?", "Tracks stay on their owners' profiles.", "Delete", onClose = { confirmDelete = false }) {
                        me?.id?.let { remove(it, true) }
                    }
                    if (confirmLeave) Confirm("Leave ${g.name}?", "You'll stop being a member.", "Leave", onClose = { confirmLeave = false }) {
                        me?.id?.let { remove(it, false) }
                    }
                    val rm = confirmRemove
                    if (rm != null) Confirm("Remove ${rm.display_name}?", "They'll be removed from ${g.name}.", "Remove", onClose = { confirmRemove = null }) {
                        remove(rm.id, false)
                    }
                }
            }
        }
    }
}

// ---- Direct messages ----
@Composable fun MessagesScreen(onBack: () -> Unit) {
    val go = LocalGo.current
    val me = Session.me
    var compose by remember { mutableStateOf(false) }
    val l = rememberLoaded(me?.id) { if (me == null) emptyList() else get<List<DmThread>>("/messages") }
    var seen by remember { mutableStateOf(Session.ticks) }
    LaunchedEffect(Session.ticks) { if (Session.ticks != seen) { seen = Session.ticks; l.reload() } }

    Column(Modifier.fillMaxSize()) {
        TopBar("Messages", onBack) {
            if (me != null) IconBtn(R.drawable.i_plus, "New message") { compose = true }
        }
        if (me == null) {
            Empty("Messages") { Btn("Sign in or create an account", solid = true) { Session.askAuth = true } }
        } else {
            Box(Modifier.weight(1f).fillMaxWidth()) {
                Show(l) { threads ->
                    if (threads.isEmpty()) Empty("No messages yet") { Btn("Find people") { go("search") } }
                    else LazyColumn(Modifier.fillMaxSize()) {
                        items(threads, key = { it.username }) { t ->
                            Row(
                                Modifier.fillMaxWidth().clickable { go("messages/${Uri.encode(t.username)}") }
                                    .padding(horizontal = 16.dp, vertical = 8.dp).heightIn(min = 60.dp),
                                Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
                            ) {
                                Avatar(t.username, t.avatar_id, 46.dp)
                                Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
                                    Txt(t.display_name, T.strong, C.ink, lines = 1)
                                    Txt((if (t.mine) "You: " else "") + t.body, T.small, C.mute, lines = 1)
                                }
                                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Txt(ago(t.created_at), T.small, C.mute)
                                    if (t.unread > 0) Box(Modifier.size(8.dp).clip(CircleShape).background(C.lit))
                                }
                            }
                        }
                        item { Spacer(Modifier.height(16.dp)) }
                    }
                }
            }
        }
    }
    if (compose) NewMessageSheet({ compose = false }) { u -> compose = false; go("messages/${Uri.encode(u)}") }
}

@Composable private fun NewMessageSheet(onClose: () -> Unit, onOpen: (String) -> Unit) {
    var name by remember { mutableStateOf("") }
    Sheet("New message", onClose) {
        Field("Username", name, { name = it }, hint = "Username", max = 24, action = ImeAction.Send, onDone = {
            val u = name.trim().trimStart('@')
            if (u.isNotEmpty()) onOpen(u)
        })
        Btn("Message", Modifier.fillMaxWidth(), solid = true, enabled = name.trim().trimStart('@').isNotEmpty()) {
            onOpen(name.trim().trimStart('@'))
        }
    }
}

@Composable fun ChatScreen(name: String, onBack: () -> Unit) {
    val go = LocalGo.current
    val me = Session.me
    Column(Modifier.fillMaxSize().imePadding().navigationBarsPadding()) {
        if (me == null) {
            TopBar("Message", onBack)
            Empty("Messages") { Btn("Sign in or create an account", solid = true) { Session.askAuth = true } }
        } else {
            val chat = rememberLoaded(name, me.id) { get<ChatBox>("/messages/${Uri.encode(name)}") }
            var seen by remember(name) { mutableStateOf(Session.ticks) }
            LaunchedEffect(Session.ticks) { if (Session.ticks != seen) { seen = Session.ticks; chat.reload() } }
            LaunchedEffect(chat.data) { if (chat.data != null) Session.refresh() }

            var draft by remember(name) { mutableStateOf("") }
            var sending by remember(name) { mutableStateOf(false) }
            fun send() {
                val body = draft.trim()
                if (body.isEmpty() || sending) return
                sending = true
                attempt({ sending = false }) {
                    act("/messages/${Uri.encode(name)}", "body" to body)
                    draft = ""
                    chat.load()
                    if (chat.error.isNotEmpty()) toast(chat.error, true)
                }
            }

            TopBar(chat.data?.user?.display_name ?: name, onBack) {
                chat.data?.user?.let { u -> IconBtn(R.drawable.i_user, "Profile") { go("user/${Uri.encode(u.username)}") } }
            }
            Box(Modifier.weight(1f).fillMaxWidth()) {
                Show(chat) { data ->
                    val msgs = data.messages
                    val listState = rememberLazyListState()
                    LaunchedEffect(msgs.size) { if (msgs.isNotEmpty()) listState.scrollToItem(0) }
                    LazyColumn(
                        Modifier.fillMaxSize(), state = listState, reverseLayout = true,
                        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        items(msgs.asReversed(), key = { it.id }) { m -> Bubble(m) }
                    }
                }
            }
            if (chat.data != null) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                    Arrangement.spacedBy(8.dp), Alignment.CenterVertically,
                ) {
                    Field("", draft, { draft = it }, Modifier.weight(1f), hint = "Write a message", max = 2000, action = ImeAction.Send, onDone = { send() })
                    Btn("Send", solid = true, busy = sending, enabled = draft.isNotBlank() && !sending) { send() }
                }
            }
        }
    }
}

@Composable private fun Bubble(m: ChatMsg) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = if (m.mine) Arrangement.End else Arrangement.Start) {
        Box(
            Modifier.widthIn(max = 300.dp).clip(Round12).background(if (m.mine) C.solid else C.raise)
                .padding(horizontal = 14.dp, vertical = 9.dp),
        ) {
            Txt(m.body, T.body, if (m.mine) C.onSolid else C.ink)
        }
    }
}

// ---- Notifications ----
@Composable fun NotificationsScreen(onBack: () -> Unit) {
    val go = LocalGo.current
    val me = Session.me
    Column(Modifier.fillMaxSize()) {
        TopBar("Notifications", onBack)
        if (me == null) {
            Empty("Notifications") { Btn("Sign in or create an account", solid = true) { Session.askAuth = true } }
        } else {
            val l = rememberLoaded(me.id) { get<List<Note>>("/notifications") }
            var seen by remember { mutableStateOf(Session.ticks) }
            LaunchedEffect(Session.ticks) { if (Session.ticks != seen) { seen = Session.ticks; l.reload() } }
            LaunchedEffect(l.data) { if (l.data != null) Session.refresh() }
            Box(Modifier.weight(1f).fillMaxWidth()) {
                Show(l) { notes ->
                    if (notes.isEmpty()) Empty("Nothing new")
                    else LazyColumn(Modifier.fillMaxSize()) {
                        items(notes, key = { it.id }) { n ->
                            val verb = when (n.type) {
                                "like" -> "liked"; "comment" -> "commented:"; "remix" -> "remixed your track as"
                                "follow" -> "followed you"; "invite" -> "invited you to a project"; "group" -> "added you to"
                                else -> "did something"
                            }
                            val line = listOf(n.display_name, verb, if (n.type == "follow") "" else n.text).filter { it.isNotEmpty() }.joinToString(" ")
                            val target = when (n.type) {
                                "like", "comment", "remix" -> "track/${Uri.encode(n.ref)}"
                                "follow" -> "user/${Uri.encode(n.username)}"
                                "invite" -> "studio/cloud/${Uri.encode(n.ref)}"
                                "group" -> "group/${Uri.encode(n.ref)}"
                                else -> "home"
                            }
                            Row(
                                Modifier.fillMaxWidth().clickable { go(target) }.padding(horizontal = 16.dp, vertical = 10.dp).heightIn(min = 60.dp),
                                Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
                            ) {
                                Avatar(n.username, n.avatar_id, 44.dp)
                                Txt(line, if (n.read) T.body else T.strong, C.ink, Modifier.weight(1f))
                                Txt(ago(n.created_at), T.small, C.mute)
                                if (!n.read) Box(Modifier.size(8.dp).clip(CircleShape).background(C.lit))
                            }
                        }
                        item { Spacer(Modifier.height(16.dp)) }
                    }
                }
            }
        }
    }
}
