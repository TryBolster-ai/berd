import type { MarketingHub } from "../types";
import { AccountsSection } from "./AccountsSection";
import { HubSection } from "./HubSection";
import { RulesSection } from "./RulesSection";
import { StripeSection } from "./StripeSection";
import { WebsiteSection } from "./WebsiteSection";

/** Where the numbers come from, and what HQ does with them by itself. The keys are not
    here: they are in Apps, once for the whole company, like those of every other app. */
export const SetupTab = ({ hub }: { hub: MarketingHub }) => (
  <div className="flex-1 overflow-y-auto b-scroll p-4 sm:p-6">
    <div className="max-w-4xl mx-auto space-y-4">
      <AccountsSection hub={hub} />
      <WebsiteSection hub={hub} />
      <StripeSection hub={hub} />
      <RulesSection hub={hub} />
      <HubSection hub={hub} />
    </div>
  </div>
);
