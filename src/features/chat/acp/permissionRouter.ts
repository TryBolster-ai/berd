import type {
  RequestPermissionRequest,
  RequestPermissionResponse,
} from "@agentclientprotocol/sdk";
import { asksPerson } from "@/features/chat/stores/permissionModeStore";
import {
  handleSecurityPermissionRequest,
  isSecurityAlert,
} from "@/features/security/acp/securityPermissionHandler";
import { answerWithoutAsking } from "@/shared/api/acpConnection";
import { getBuildFeatureState } from "@/shared/profile/buildProfile";
import { askPerson } from "./askPerson";

/**
 * The one place that decides who answers when an agent asks whether it may do
 * something.
 *
 * - A security alert goes to its own panel, in builds that look for them.
 * - What a chat asks that the person set to ask is the person's to decide.
 * - Every other chat is answered with yes, as it always was. That is Berd's
 *   promise of not getting in the way, and nobody there would see a question.
 */
export function routePermissionRequest(
  request: RequestPermissionRequest,
  signal?: AbortSignal,
): Promise<RequestPermissionResponse> {
  const { securityMl } = getBuildFeatureState();
  if (
    asksPerson(request.sessionId) &&
    !(securityMl && isSecurityAlert(request))
  ) {
    return askPerson(request, signal);
  }
  return securityMl
    ? handleSecurityPermissionRequest(request, signal)
    : Promise.resolve(answerWithoutAsking(request));
}
