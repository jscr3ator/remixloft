package com.remixloft.app

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp

@Composable fun TextLink(text: String, onClick: () -> Unit) = Txt(text, T.small.copy(textDecoration = TextDecoration.Underline), C.soft, Modifier.clickable(onClick = onClick).padding(vertical = 12.dp))

/** Sign in, sign up and the two ways back in after a forgotten password. */
@Composable fun AuthSheet(start: String = "login") {
    val go = LocalGo.current; val close = { Session.askAuth = false }
    var mode by remember { mutableStateOf(start) }; var busy by remember { mutableStateOf(false) }; var sent by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }; var password by remember { mutableStateOf("") }; var email by remember { mutableStateOf("") }; var code by remember { mutableStateOf("") }; var agree by remember { mutableStateOf(false) }
    val submit = submit@{ if (busy) return@submit; busy = true
        attempt({ busy = false }) {
            val who = name.trim()
            if (mode == "forgot") { act("/forgot", "who" to who); sent = true; return@attempt }
            if (!Regex("[a-zA-Z0-9_]{3,24}").matches(who)) throw ApiError("Usernames are 3–24 letters, numbers or underscores", 0)
            if (mode != "login" && password.length < 10) throw ApiError("Use a password with at least 10 characters", 0)
            if (mode == "signup" && !agree) throw ApiError("Tick the box to agree to the terms", 0)
            val key = passwordKey(who, password)
            when (mode) { "signup" -> act("/signup", "username" to who, "key" to key, "email" to email.trim(), "agree" to true); "login" -> act("/login", "username" to who, "key" to key); else -> act("/recover", "username" to who, "key" to key, "code" to code.trim()) }
            Session.refresh(); close(); toast(when (mode) { "signup" -> "You're in"; "login" -> "Welcome back"; else -> "Password changed" })
        } }
    Sheet(when (mode) { "signup" -> "Create your account"; "login" -> "Sign in"; else -> "Reset your password" }, close) {
        if (sent) Txt("If that account has a confirmed email, a reset link is on its way. Check your spam folder too.") else {
            Field(if (mode == "forgot") "Username or email" else "Username", name, { name = it }, max = if (mode == "forgot") 200 else 24, action = if (mode == "forgot") ImeAction.Done else ImeAction.Next, onDone = if (mode == "forgot") submit else null)
            if (mode == "recover") Field("Recovery code", code, { code = it }, action = ImeAction.Next)
            if (mode != "forgot") Field(if (mode == "recover") "New password" else "Password", password, { password = it }, secret = true, action = if (mode == "signup") ImeAction.Next else ImeAction.Done, onDone = if (mode == "signup") null else submit)
            if (mode == "signup") {
                Field("Email (optional, to reset your password)", email, { email = it }, type = KeyboardType.Email, max = 200, action = ImeAction.Done, onDone = submit)
                Row(Modifier.fillMaxWidth().clickable { agree = !agree }, verticalAlignment = Alignment.CenterVertically) { Checkbox(agree, { agree = it }, colors = CheckboxDefaults.colors(C.solid, C.mute, C.onSolid)); Txt("I'm 13 or older and agree to the terms and privacy policy.", T.small, modifier = Modifier.weight(1f)) }
                Row(horizontalArrangement = Arrangement.spacedBy(20.dp)) { TextLink("Read the terms") { close(); go("doc/terms") }; TextLink("Read the privacy policy") { close(); go("doc/privacy") } }
            }
            Btn(when (mode) { "signup" -> "Create account"; "login" -> "Sign in"; "forgot" -> "Email me a link"; else -> "Set new password" }, Modifier.fillMaxWidth(), solid = true, busy = busy, enabled = name.isNotBlank() && (mode == "forgot" || password.isNotEmpty())) { submit() }
        }
        Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
            if (mode == "signup") TextLink("I already have an account") { mode = "login" } else TextLink("Create an account") { sent = false; mode = "signup" }
            if (mode == "forgot") TextLink("Use a recovery code") { sent = false; mode = "recover" } else TextLink("Forgot password") { sent = false; mode = "forgot" }
        }
    }
}
/** Where the links in emails land: `kind` is "confirm" or "reset", `code` is "username.token". */
@Composable fun EmailLinkScreen(kind: String, code: String, onDone: () -> Unit) {
    val name = code.substringBefore("."); val token = code.substringAfter(".", ""); var password by remember { mutableStateOf("") }; var busy by remember { mutableStateOf(false) }
    Column { TopBar(if (kind == "confirm") "Confirm your email" else "Set a new password", onDone)
        Column(Modifier.padding(16.dp), Arrangement.spacedBy(16.dp)) {
            Txt("For @$name", T.body, C.soft)
            if (kind == "reset") Field("New password", password, { password = it }, secret = true)
            Btn(if (kind == "confirm") "Confirm email" else "Set password", Modifier.fillMaxWidth(), solid = true, busy = busy, enabled = kind == "confirm" || password.length >= 10) { busy = true
                attempt({ busy = false }) { if (kind == "confirm") act("/email/confirm", "token" to token) else act("/reset", "token" to token, "key" to passwordKey(name, password)); Session.refresh(); toast(if (kind == "confirm") "Email confirmed" else "Password changed"); onDone() } }
        } }
}
