import '../../../notifications/presentation/providers/notification_providers.dart';

import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:dio/dio.dart';

import '../widgets/message_metadata.dart';
import '../widgets/whatsapp_template_sheet.dart';
import '../../../../core/realtime/realtime_providers.dart';
import '../../../../core/network/api_client.dart';
import '../../domain/entities/conversation.dart';
import '../../domain/usecases/conversation_usecases.dart';
import '../providers/conversation_providers.dart';
import '../providers/whatsapp_template_providers.dart';

class ConversationDetailPage extends ConsumerStatefulWidget {
  const ConversationDetailPage({
    super.key,
    required this.id,
    required this.name,
  });
  final String id, name;
  @override
  ConsumerState<ConversationDetailPage> createState() =>
      _ConversationDetailPageState();
}

class _ConversationDetailPageState extends ConsumerState<ConversationDetailPage>
    with WidgetsBindingObserver {
  final input = TextEditingController();
  bool sending = false, sheetOpen = false, forcedClosed = false;
  String? error;
  Timer? debounce, expiry;
  String? lastReadKey;
  bool marking = false;
  Future<void> markVisible(Conversation c) async {
    if (!mounted ||
        marking ||
        ModalRoute.of(context)?.isCurrent != true ||
        WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed)
      return;
    final ids = c.messages
        .where((m) => m.direction == 'INBOUND')
        .map((m) => m.id)
        .toList();
    final key = ids.isEmpty ? 'empty' : ids.last;
    if (lastReadKey == key) return;
    marking = true;
    try {
      await ref
          .read(notificationRepositoryProvider)
          .readConversation(widget.id);
      if (mounted) {
        lastReadKey = key;
        ref.invalidate(unreadCountsProvider);
      }
    } catch (_) {
      /* retry on next refresh */
    } finally {
      marking = false;
    }
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    debounce?.cancel();
    expiry?.cancel();
    input.dispose();
    super.dispose();
  }

  void refresh() {
    final wa =
        ref.read(conversationDetailProvider(widget.id)).asData?.value.channel ==
        'WHATSAPP';
    ref.invalidate(conversationDetailProvider(widget.id));
    if (wa) ref.invalidate(messagingWindowProvider(widget.id));
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) refresh();
  }

  Future<void> send(Conversation c) async {
    final body = input.text.trim();
    if (body.isEmpty || sending || sheetOpen) return;
    if (c.channel == 'WHATSAPP' &&
        (forcedClosed ||
            ref.read(messagingWindowProvider(c.id)).asData?.value.canSendText !=
                true))
      return;
    setState(() {
      sending = true;
      error = null;
    });
    try {
      await SendMessage(ref.read(conversationRepositoryProvider))(
        widget.id,
        body,
      );
      if (!mounted) return;
      if (input.text.trim() == body) input.clear();
      ref.invalidate(conversationDetailProvider(widget.id));
    } on DioException catch (e) {
      if (mounted) {
        final d = e.response?.data;
        final expired = d is Map && d['code'] == 'WHATSAPP_WINDOW_EXPIRED';
        setState(() {
          forcedClosed = expired || forcedClosed;
          error = expired
              ? 'Messaging window expired. Send an approved template.'
              : mapDioError(e).toString();
        });
        if (expired) ref.invalidate(messagingWindowProvider(widget.id));
      }
    } catch (_) {
      if (mounted) setState(() => error = 'Unable to send message.');
    } finally {
      if (mounted) setState(() => sending = false);
    }
  }

  Future<void> openTemplates(Conversation c) async {
    if (sheetOpen || sending) return;
    setState(() => sheetOpen = true);
    try {
      final sent = await showModalBottomSheet<bool>(
        context: context,
        isScrollControlled: true,
        useSafeArea: true,
        showDragHandle: true,
        isDismissible: false,
        enableDrag: false,
        builder: (_) => WhatsAppTemplateSheet(conversation: c),
      );
      if (!mounted) return;
      if (sent == true) {
        refresh();
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Template sent. Waiting for customer reply.'),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => sheetOpen = false);
    }
  }

  Widget composer(Conversation c) {
    if (c.channel.isEmpty)
      return const Padding(
        padding: EdgeInsets.all(12),
        child: Text(
          'Unable to identify conversation channel. Refresh to retry.',
        ),
      );
    if (c.channel == 'WHATSAPP') {
      final window = ref.watch(messagingWindowProvider(c.id));
      if (window.isLoading)
        return const Padding(
          padding: EdgeInsets.all(12),
          child: LinearProgressIndicator(),
        );
      final w = window.asData?.value;
      if (w == null)
        return TextButton.icon(
          onPressed: () => ref.invalidate(messagingWindowProvider(c.id)),
          icon: const Icon(Icons.refresh),
          label: const Text('Unable to verify messaging window. Retry'),
        );
      if (!w.canSendText || forcedClosed) {
        final colors = Theme.of(context).colorScheme;
        return Container(
          margin: const EdgeInsets.all(12),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: colors.surfaceContainerHighest,
            borderRadius: BorderRadius.circular(16),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Icon(
                    Icons.lock_outline,
                    color: colors.onSurfaceVariant,
                    size: 20,
                  ),
                  const SizedBox(width: 8),
                  const Expanded(
                    child: Text(
                      '24-hour messaging window closed',
                      style: TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                'Send an approved template and wait for the customer to reply.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 10),
              FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xFF16865B),
                  foregroundColor: Colors.white,
                ),
                onPressed:
                    w.canSendTemplate &&
                        !sending &&
                        !sheetOpen &&
                        c.phone?.isNotEmpty == true &&
                        c.channelAccountId?.isNotEmpty == true
                    ? () => openTemplates(c)
                    : null,
                icon: const Icon(Icons.description_outlined),
                label: const Text('Send WhatsApp template'),
              ),
            ],
          ),
        );
      }
    }
    return Padding(
      padding: const EdgeInsets.all(12),
      child: Row(
        children: [
          Expanded(
            child: TextField(
              controller: input,
              maxLines: 3,
              minLines: 1,
              decoration: const InputDecoration(hintText: 'Type a message'),
            ),
          ),
          IconButton(
            onPressed: sending ? null : () => send(c),
            icon: sending
                ? const SizedBox(
                    width: 20,
                    height: 20,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.send),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final result = ref.watch(conversationDetailProvider(widget.id));
    final loaded = result.asData?.value;
    if (loaded != null)
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) markVisible(loaded);
      });
    if (result.asData?.value.channel == 'WHATSAPP')
      ref.listen(messagingWindowProvider(widget.id), (_, next) {
        final w = next.asData?.value;
        if (w == null) return;
        expiry?.cancel();
        if (w.canSendText) {
          if (forcedClosed) setState(() => forcedClosed = false);
          final seconds = w.remainingSeconds - 60;
          expiry = Timer(Duration(seconds: seconds > 0 ? seconds : 1), () {
            if (mounted) {
              setState(() => forcedClosed = true);
              ref.invalidate(messagingWindowProvider(widget.id));
            }
          });
        }
      });
    ref.listen(realtimeEventsProvider, (_, next) {
      final e = next.asData?.value;
      if (e == null ||
          !(e.name.startsWith('message.') ||
              e.name.startsWith('conversation.')))
        return;
      final p = e.payload;
      if (p is Map) {
        final id =
            p['conversationId'] ??
            (p['message'] is Map ? p['message']['conversationId'] : null);
        if (id != null && id != widget.id) return;
      }
      debounce?.cancel();
      debounce = Timer(const Duration(milliseconds: 800), () {
        if (mounted) refresh();
      });
    });
    final colors = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.name),
        actions: [
          IconButton(onPressed: refresh, icon: const Icon(Icons.refresh)),
        ],
      ),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 960),
            child: Column(
          children: [
            Expanded(
              child: result.when(
                loading: () => const Center(child: CircularProgressIndicator()),
                error: (_, s) =>
                    const Center(child: Text('Unable to load messages.')),
                data: (c) => ListView.builder(
                  reverse: true,
                  padding: const EdgeInsets.all(16),
                  itemCount: c.messages.length,
                  itemBuilder: (context, i) {
                    final m = c.messages[c.messages.length - 1 - i];
                    final out = m.direction == 'OUTBOUND';
                    return Align(
                      alignment: out
                          ? Alignment.centerRight
                          : Alignment.centerLeft,
                      child: Container(
                        constraints: BoxConstraints(
                          maxWidth: (MediaQuery.sizeOf(context).width * .75).clamp(0.0, 600.0).toDouble(),
                        ),
                        margin: const EdgeInsets.symmetric(vertical: 4),
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: out
                              ? colors.primaryContainer
                              : colors.surfaceContainerHighest,
                          borderRadius: BorderRadius.circular(16),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            if (m.type == 'TEMPLATE')
                              const Padding(
                                padding: EdgeInsets.only(bottom: 4),
                                child: Text(
                                  'WhatsApp template',
                                  style: TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                            Text(m.body.isEmpty ? '[${m.type}]' : m.body),
                            const SizedBox(height: 4),
                            Align(
                              alignment: Alignment.centerRight,
                              widthFactor: 1,
                              child: MessageMetadata(
                                date: m.date,
                                status: m.status,
                                outgoing: out,
                              ),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
              ),
            ),
            if (error != null)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                child: Text(error!, style: TextStyle(color: colors.error)),
              ),
            if (result.asData?.value != null) composer(result.asData!.value),
          ],
        ),
          ),
        ),
      ),
    );
  }
}
