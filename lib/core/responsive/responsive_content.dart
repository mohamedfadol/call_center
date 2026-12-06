import 'package:flutter/material.dart';
import 'app_breakpoints.dart';

class ResponsiveContent extends StatelessWidget {
  const ResponsiveContent({super.key, required this.child, required this.maxWidth,
    this.centered = false, this.storageKey});
  final Widget child;
  final double maxWidth;
  final bool centered;
  final Key? storageKey;

  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, constraints) {
    final padding = constraints.maxWidth >= AppBreakpoints.tablet ? 24.0 : 16.0;
    return Align(
      alignment: centered ? Alignment.center : Alignment.topCenter,
      child: SingleChildScrollView(
        key: storageKey,
        padding: EdgeInsets.all(padding),
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: maxWidth),
          child: SizedBox(width: double.infinity, child: child),
        ),
      ),
    );
  });
}
