package com.remixloft.app

import androidx.compose.runtime.Composable

@Composable fun HomeScreen() = Empty("Home")
@Composable fun SearchScreen() = Empty("Search")
@Composable fun TrackScreen(id: String, onBack: () -> Unit) = Empty("Track")
@Composable fun AlbumScreen(id: String, onBack: () -> Unit) = Empty("Album")
@Composable fun ProfileScreen(name: String, onBack: () -> Unit) = Empty("Profile")
@Composable fun FollowScreen(name: String, kind: String, onBack: () -> Unit) = Empty("Follow")
@Composable fun GroupsScreen() = Empty("Groups")
@Composable fun GroupScreen(slug: String, onBack: () -> Unit) = Empty("Group")
@Composable fun MessagesScreen(onBack: () -> Unit) = Empty("Messages")
@Composable fun ChatScreen(name: String, onBack: () -> Unit) = Empty("Chat")
@Composable fun NotificationsScreen(onBack: () -> Unit) = Empty("Notifications")
@Composable fun SettingsScreen(onBack: () -> Unit) = Empty("Settings")
@Composable fun DocScreen(id: String, onBack: () -> Unit) = Empty("Doc")
@Composable fun CreditsScreen(onBack: () -> Unit) = Empty("Credits")
@Composable fun SupportScreen(onBack: () -> Unit) = Empty("Support")
@Composable fun AdminScreen(onBack: () -> Unit) = Empty("Admin")
@Composable fun ReportSheet(kind: String, id: String, onClose: () -> Unit) = Empty("Report")
@Composable fun LibraryScreen() = Empty("Projects")
@Composable fun StudioScreen(path: String, onBack: () -> Unit) = Empty("Studio")
