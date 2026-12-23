/**
 * Security verification module
 * Verifies runner master key without embedding plaintext secrets in source code.
 * Supports overriding via Vite env var `VITE_RUNNER_SECURITY_KEY` (or SHA-256 digest `VITE_RUNNER_SECURITY_KEY_SHA256`).
 */

const DEFAULT_SECURITY_KEY_SHA256 =
  '0a0eb6ac25ba200ac7b0cbc6005201ddffea08c307ec85bacb601427c5297b8e';

async function sha256Hex(input: string): Promise<string | null> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(input);
      const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fall through to null if Web Crypto API is unavailable
  }
  return null;
}

export async function verifySecurityKeyInput(inputKey: string | null): Promise<boolean> {
  if (!inputKey) return false;
  const trimmed = inputKey.trim();
  if (!trimmed) return false;

  const envPlainKey =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_RUNNER_SECURITY_KEY
      ? String(import.meta.env.VITE_RUNNER_SECURITY_KEY).trim()
      : '';
  if (envPlainKey) {
    return trimmed === envPlainKey;
  }

  const expectedHash =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_RUNNER_SECURITY_KEY_SHA256
      ? String(import.meta.env.VITE_RUNNER_SECURITY_KEY_SHA256).trim().toLowerCase()
      : DEFAULT_SECURITY_KEY_SHA256;

  const digest = await sha256Hex(trimmed);
  if (!digest) return false;
  return digest === expectedHash;
}

// Event listener for opening the custom sleek security modal
type SecurityPromptCallback = (isAuthorized: boolean) => void;

let activePromptResolver: SecurityPromptCallback | null = null;
let promptListener: ((actionName: string) => void) | null = null;

export function registerSecurityPromptListener(
  listener: (actionName: string) => void
) {
  promptListener = listener;
}

export function unregisterSecurityPromptListener() {
  promptListener = null;
}

export async function resolveSecurityPrompt(inputKey: string | null): Promise<boolean> {
  const isValid = await verifySecurityKeyInput(inputKey);
  if (activePromptResolver) {
    const resolver = activePromptResolver;
    activePromptResolver = null;
    resolver(isValid);
  }
  return isValid;
}

/**
 * Main function to request security key confirmation.
 * Uses custom glassmorphic modal if registered, with graceful window.prompt fallback.
 */
export async function verifyRunnerSecurityKey(actionTitle = '데이터 변경'): Promise<boolean> {
  const currentListener = promptListener;
  if (currentListener) {
    return new Promise((resolve) => {
      activePromptResolver = (isAuthorized) => {
        resolve(isAuthorized);
      };
      currentListener(actionTitle);
    });
  }

  // Fallback to browser prompt if modal is unmounted
  const userInput = window.prompt(
    `[보안 인증] ${actionTitle}을(를) 진행하시려면 보안 키(비밀번호)를 입력하세요:`
  );

  if (userInput === null) {
    return false;
  }

  if (await verifySecurityKeyInput(userInput)) {
    return true;
  } else {
    alert('비밀번호가 올바르지 않습니다. 작업이 취소되었습니다.');
    return false;
  }
}
