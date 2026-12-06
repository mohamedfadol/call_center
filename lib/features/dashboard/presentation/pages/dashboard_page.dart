import 'package:flutter/material.dart';
import '../../../../core/responsive/app_breakpoints.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../../auth/domain/entities/agent.dart';
import '../../../sip/domain/entities/sip_config.dart';
import '../../../sip/presentation/providers/sip_providers.dart';
import '../../../call_history/presentation/providers/call_history_providers.dart';
import '../../../call_history/presentation/widgets/call_history_tile.dart';
import '../widgets/dashboard_metric.dart';

class DashboardPage extends ConsumerWidget {
  const DashboardPage({
    super.key,
    required this.agent,
    required this.openPhone,
    this.openInbox,
    this.openHistory,
  });
  final Agent agent;
  final VoidCallback openPhone;
  final VoidCallback? openInbox, openHistory;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final sip = ref.watch(sipRegistrationProvider).asData?.value;
    final registered = sip?.status == SipStatus.registered;
    final history = ref.watch(callHistoryProvider);
    final now = DateTime.now();
    final workspace = <Widget>[
        Text(DateFormat('EEEE, d MMMM').format(now), style: theme.textTheme.bodySmall,),
        const SizedBox(height: 6),
        Text('Welcome, ${agent.name}',style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),),
        Text(agent.organizationName, style: theme.textTheme.bodyMedium),
        const SizedBox(height: 10),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            color: const Color(0xFF14243D),
            borderRadius: BorderRadius.circular(24),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Icon(Icons.headset_mic, color: Colors.white),
                  const SizedBox(width: 10),
                  const Expanded(
                    child: Text(
                      'Phone workspace',
                      style: TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),
                  Icon(
                    Icons.circle,
                    size: 10,
                    color: registered ? const Color(0xFF86EFAC) : const Color(0xFFFBBF24),
                  ),
                ],
              ),
              const SizedBox(height: 18),
              const Text('Your extension', style: TextStyle(color: Color(0xFFBACBE3)),),
              Text(
                sip?.extension ?? 'Not assigned',
                style: const TextStyle(
                  color: Colors.white,
                  fontSize: 28,
                  fontWeight: FontWeight.bold,
                ),
              ),
              const Divider(color: Color(0xFF35465E), height: 28),
              const SizedBox(height: 8),
              SizedBox(
                width: double.infinity,
                child: FilledButton.icon(
                  style: FilledButton.styleFrom(
                    backgroundColor: Colors.white,
                    foregroundColor: const Color(0xFF14243D),
                  ),
                  onPressed: openPhone,
                  icon: const Icon(Icons.dialpad),
                  label: const Text('Open phone'),
                ),
              ),
              if (sip?.status == SipStatus.failed ||
                  sip?.status == SipStatus.disconnected)
                TextButton(
                  onPressed: () => ref.invalidate(sipRegistrationProvider),
                  child: const Text('Retry SIP', style: TextStyle(color: Colors.white),),
                ),
            ],
          ),
        ),
    ];
    final activity = <Widget>[
        const SizedBox(height: 5),
        Row(
          children: [
            Expanded(
              child: Text(
                'Today’s activity',
                style: theme.textTheme.titleLarge?.copyWith(
                  fontWeight: FontWeight.bold,
                ),
              ),
            ),
            IconButton(
              tooltip: 'Refresh calls',
              onPressed: history.isLoading ? null : () => ref.invalidate(callHistoryProvider),
              icon: const Icon(Icons.refresh),
            ),
          ],
        ),
        const SizedBox(height: 2),
        history.when(
          data: (calls) {
            final today = calls.where((c) => c.date != null && DateUtils.isSameDay(c.date!.toLocal(), now),).toList();
            return Row(
              children: [
                Expanded(
                  child: DashboardMetric(
                    label: 'Total calls',
                    value: today.length,
                    icon: Icons.call,
                    color: const Color(0xFF2563EB),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: DashboardMetric(
                    label: 'Incoming',
                    value: today.where((c) => c.direction == 'INBOUND').length,
                    icon: Icons.call_received,
                    color: const Color(0xFF16865B),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: DashboardMetric(
                    label: 'Outgoing',
                    value: today.where((c) => c.direction == 'OUTBOUND').length,
                    icon: Icons.call_made,
                    color: const Color(0xFF7C3AED),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: DashboardMetric(
                    label: 'No answer',
                    value: today.where((c) => c.status == 'NO_ANSWER').length,
                    icon: Icons.phone_missed,
                    color: theme.colorScheme.error,
                  ),
                ),
              ],
            );
          },
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (_, __) =>
              const Text('Call activity unavailable. Tap refresh to retry.'),
        ),
        const SizedBox(height: 2),
        Row(
          children: [
            Expanded(
              child: Text(
                'Recent calls',
                style: theme.textTheme.titleLarge?.copyWith(
                  fontWeight: FontWeight.bold,
                ),
              ),
            ),
            TextButton(onPressed: openHistory, child: const Text('View all')),
          ],
        ),
        history.when(
          data: (calls) {
            final sorted = [...calls]
              ..sort((a, b) => (b.date?.millisecondsSinceEpoch ?? 0).compareTo(a.date?.millisecondsSinceEpoch ?? 0,),);
            if (sorted.isEmpty) return const Text('No recent calls');
            return Column(
              children: [
                for (final call in sorted.take(3)) CallHistoryTile(call: call),
              ],
            );
          },
          loading: () => const LinearProgressIndicator(),
          error: (_, __) => const Text('Recent calls unavailable'),
        ),
    ];
    return LayoutBuilder(builder: (context, constraints) {
      if (constraints.maxWidth < AppBreakpoints.twoColumns) {
        return Column(crossAxisAlignment: CrossAxisAlignment.start,
          children: [...workspace, ...activity]);
      }
      return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: workspace)),
        const SizedBox(width: 24),
        Expanded(flex: 2, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: activity)),
      ]);
    });
  }
}
