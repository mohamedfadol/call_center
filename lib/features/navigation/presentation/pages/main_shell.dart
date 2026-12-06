import 'dart:async';
import '../../../../core/responsive/app_breakpoints.dart';
import '../../../../core/responsive/responsive_content.dart';

import '../../../../core/firebase/push_service.dart';
import '../../../conversations/presentation/pages/conversation_detail_page.dart';
import '../../../notifications/presentation/providers/notification_providers.dart';
import '../../../notifications/presentation/widgets/count_badge.dart';
import '../../../notifications/presentation/pages/notifications_page.dart';

import 'package:flutter/material.dart';

import '../../../call_history/presentation/pages/call_history_page.dart';
import '../../../conversations/presentation/pages/conversations_page.dart';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../auth/domain/entities/agent.dart';
import '../../../calls/presentation/pages/phone_page.dart';
import '../../../calls/domain/enums/phone_phase.dart';
import '../../../calls/presentation/pages/incoming_call_page.dart';
import '../../../calls/presentation/providers/call_providers.dart';
import '../../../calls/presentation/providers/incoming_ui_owner_provider.dart';
import '../../../dashboard/presentation/pages/dashboard_page.dart';
import '../../../settings/presentation/pages/settings_page.dart';

class MainShell extends ConsumerStatefulWidget {
  const MainShell({super.key, required this.agent});
  final Agent agent;
  @override
  ConsumerState<MainShell> createState() => _MainShellState();
}

class _MainShellState extends ConsumerState<MainShell> {
  int _index = 0;
  StreamSubscription<Map<String, dynamic>>? _pushSubscription;
  @override
  void initState() {
    super.initState();
    _pushSubscription = PushService.taps.stream.listen((_) => _openPush());
    WidgetsBinding.instance.addPostFrameCallback((_) => _openPush());
  }

  void _openPush() {
    if (!mounted) return;
    final data = PushService.pending;
    if (data == null) return;
    final call = ref.read(phoneStateProvider).asData?.value;
    if (call?.busy == true) return;
    PushService.pending = null;
    if (data['userId'] != widget.agent.id ||
        data['organizationId'] != widget.agent.organizationId)
      return;
    final id = data['conversationId'];
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => id is String && id.isNotEmpty
            ? ConversationDetailPage(id: id, name: 'Conversation')
            : const NotificationsPage(),
      ),
    );
  }

  @override
  void dispose() {
    _pushSubscription?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    ref.watch(notificationSyncProvider);
    final unread = ref.watch(unreadCountsProvider).asData?.value;
    final notifications = ref.watch(notificationCountProvider).asData?.value;
    final call = ref.watch(phoneStateProvider).asData?.value;
    final busy = call?.busy ?? false;
    final incoming = call?.phase == PhonePhase.incoming;
    final owner = incoming ? ref.watch(nativeIncomingOwnerProvider) : null;
    final nativeOwns = incoming &&
        (owner!.isLoading || owner.asData?.value == true);
    final answering = nativeOwns && ref.watch(callControllerProvider).working;
    final index = nativeOwns ? (answering ? 2 : (_index == 2 ? 0 : _index)) : (busy ? 2 : _index);
    final pages = [
      DashboardPage(
        agent: widget.agent,
        openPhone: () => setState(() => _index = 2),
        openInbox: () => setState(() => _index = 1),
        openHistory: () => setState(() => _index = 3),
      ),
      const ConversationsPage(),
      const PhonePage(),
      const CallHistoryPage(),
      SettingsPage(agent: widget.agent),
    ];
    if (incoming && !nativeOwns) {
      final error = ref.watch(callControllerProvider).error;
      return Scaffold(
        body: SafeArea(
          child: Column(
            children: [
              if (error != null)
                Padding(padding: const EdgeInsets.all(12), child: Text(error)),
              Expanded(child: IncomingCallPage(call: call!)),
            ],
          ),
        ),
      );
    }
    final width = MediaQuery.sizeOf(context).width;
    final wide = width >= AppBreakpoints.tablet;
    final extended = width >= AppBreakpoints.expanded;
    final icons = <Widget>[
      const Icon(Icons.home_outlined),
      CountBadge(count: unread?.total, child: const Icon(Icons.forum_outlined)),
      const Icon(Icons.dialpad),
      const Icon(Icons.history),
      const Icon(Icons.settings_outlined),
    ];
    const labels = ['Home', 'Inbox', 'Phone', 'History', 'Settings'];
    final maxWidth = <double>[1200, 960, 440, 1100, 680][index];
    return Scaffold(
      appBar: AppBar(
        actions: [
          IconButton(
            tooltip: 'Notifications',
            onPressed: busy
                ? null
                : () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => const NotificationsPage(),
                    ),
                  ),
            icon: CountBadge(
              count: notifications,
              child: const Icon(Icons.notifications_outlined),
            ),
          ),
        ],
        title: Text(
          ['Tiara Group', 'Inbox', 'Phone', 'History', 'Settings'][index],
          style: const TextStyle(fontWeight: FontWeight.w800),
        ),
      ),
      body: SafeArea(
        child: Row(
          children: [
            if (wide)
              NavigationRail(
                extended: extended,
                scrollable: true,
                labelType: extended ? NavigationRailLabelType.none : NavigationRailLabelType.all,
                selectedIndex: index,
                onDestinationSelected: busy ? null : (i) => setState(() => _index = i),
                destinations: [
                  for (var i = 0; i < labels.length; i++)
                    NavigationRailDestination(icon: icons[i], label: Text(labels[i])),
                ],
              ),
            if (wide) const VerticalDivider(width: 1),
            Expanded(
              key: const ValueKey('workspace'),
              child: ResponsiveContent(
                maxWidth: maxWidth,
                centered: index == 2 || index == 4,
                storageKey: PageStorageKey(index),
                child: pages[index],
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: wide ? null : NavigationBar(
        selectedIndex: index,
        onDestinationSelected: busy ? null : (i) => setState(() => _index = i),
        destinations: [
          for (var i = 0; i < labels.length; i++)
            NavigationDestination(icon: icons[i], label: labels[i]),
        ],
      ),
    );
  }
}
