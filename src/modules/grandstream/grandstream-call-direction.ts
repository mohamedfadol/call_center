export type PbxCallDirection = | 'INTERNAL' | 'INBOUND' | 'OUTBOUND' | 'UNKNOWN';

export function classifyCallDirection(
  caller: string,
  callee: string,
  extensionNumbers: ReadonlySet<string>,
): PbxCallDirection {
  const callerInternal = extensionNumbers.has(caller.trim());
  const calleeInternal = extensionNumbers.has(callee.trim());

  if (callerInternal && calleeInternal) {
    return 'INTERNAL';
  }

  if (!callerInternal && calleeInternal) {
    return 'INBOUND';
  }

  if (callerInternal && !calleeInternal) {
    return 'OUTBOUND';
  }

  return 'UNKNOWN';
}