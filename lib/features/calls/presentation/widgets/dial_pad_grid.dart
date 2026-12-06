import 'package:flutter/material.dart';

class DialPadGrid extends StatelessWidget {
  const DialPadGrid({super.key, required this.onKey});
  final ValueChanged<String> onKey;
  static const letters = [
    '',
    'ABC',
    'DEF',
    'GHI',
    'JKL',
    'MNO',
    'PQRS',
    'TUV',
    'WXYZ',
    '',
    '+',
    '',
  ];
  @override
  Widget build(BuildContext context) => Column(
    children: [
      for (var row = 0; row < 4; row++)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 5),
          child: Row(
            children: [
              for (var col = 0; col < 3; col++)
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 5),
                    child: SizedBox(
                      height: MediaQuery.sizeOf(context).height < 500 ? 56 : 72,
                      child: Material(
                        color: Theme.of(context)
                            .colorScheme
                            .surfaceContainerHighest,
                        borderRadius: BorderRadius.circular(20),
                        child: InkWell(
                          borderRadius: BorderRadius.circular(20),
                          onTap: () => onKey('123456789*0#'[row * 3 + col]),
                          onLongPress: row == 3 && col == 1
                              ? () => onKey('+')
                              : null,
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Text(
                                '123456789*0#'[row * 3 + col],
                                style: Theme.of(context)
                                    .textTheme
                                    .headlineSmall,
                              ),
                              Text(
                                letters[row * 3 + col],
                                style: Theme.of(context).textTheme.labelSmall,
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
      TextButton(onPressed: () => onKey('+'), child: const Text('+')),
    ],
  );
}
