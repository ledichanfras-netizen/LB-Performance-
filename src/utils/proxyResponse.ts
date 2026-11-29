export function isHtmlProxyResponse(text: string): boolean {
  const trimmed = String(text || '').trim();
  if (!trimmed) return false;
  return /^<(?:!doctype|html|head|body|script|title|meta|div)\b/i.test(trimmed);
}

export function isEmbeddedIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export async function requestIframeStorageAccess(): Promise<boolean> {
  if (!isEmbeddedIframe()) return true;
  try {
    if (typeof document !== 'undefined' && typeof document.requestStorageAccess === 'function') {
      await document.requestStorageAccess();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function formatHtmlConnectionError(status: number, inIframe: boolean): string {
  if (inIframe) {
    return 'O navegador bloqueou os cookies de segurança nesta visualização (iframe). Toque em "Abrir em Nova Aba" abaixo ou use o menu (••• → Abrir em nova aba).';
  }
  return `O servidor retornou uma resposta temporária inválida (HTTP ${status}). Aguarde alguns segundos e tente novamente.`;
}
