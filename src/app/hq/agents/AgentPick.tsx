import { useState } from "react";
import { useAgentStore } from "@/features/agents/stores/agentStore";
import { useAgentModelPickerState } from "@/features/chat/hooks/useAgentModelPickerState";
import {
  getStoredModelPreference,
  setStoredModelPreference,
} from "@/features/chat/lib/modelPreferences";
import { AgentModelPicker } from "@/features/chat/ui/AgentModelPicker";

/** The agent and its model, in the menu the chat has too. The model is kept for each agent
    as the chat keeps it, so what is picked in one place holds in the other. An agent that
    cannot be used yet leads to where people sign in to it. */
export function AgentPick({
  harness,
  onPick,
}: {
  harness: string;
  onPick: (harness: string) => void;
}) {
  const providers = useAgentStore((s) => s.providers);
  // The model is not in a store that says when it changes, so this draws it again.
  const [, setPicks] = useState(0);
  const picker = useAgentModelPickerState({
    providers,
    selectedProvider: harness,
    onProviderSelected: onPick,
    onModelSelected: (model, agent = harness) => {
      setStoredModelPreference(agent, {
        modelId: model.id,
        modelName: model.displayName ?? model.name,
        providerId: model.providerId ?? agent,
      });
      setPicks((n) => n + 1);
      onPick(agent);
      return true;
    },
  });
  const model = getStoredModelPreference(harness);
  return (
    <AgentModelPicker
      agents={picker.pickerAgents}
      selectedAgentId={picker.selectedAgentId}
      onAgentChange={picker.handleProviderChange}
      currentModelId={model?.modelId}
      currentModelProviderId={model?.providerId}
      currentModelName={model?.modelName}
      availableModels={picker.availableModels}
      favoriteModels={picker.favoriteModels}
      modelsLoading={picker.modelsLoading}
      modelStatusMessage={picker.modelStatusMessage}
      onModelChange={picker.handleModelChange}
      onOpen={picker.handlePickerOpen}
      providerColumnMode="visible"
      contentAlign="start"
    />
  );
}
