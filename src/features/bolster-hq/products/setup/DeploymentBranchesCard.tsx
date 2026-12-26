import { useState } from "react";
import { openExternalUrl } from "../../platform/bridge";
import { ErrorText, INPUT_CLASS } from "../../workflows/fields";
import { Muted, Pill, Section, useAction } from "../parts";
import type { Product, ProductDeployConfig } from "../types";
import { productApi } from "../useProducts";
import { Button } from "./pieces";

const DEFAULT_DEPLOY: ProductDeployConfig = {
  autoManage: false,
  liveBranch: "main",
  stagingBranch: "develop",
  nextBranch: "next",
  endpointTemplate: "https://{branch}.staging.bolsterbuilt.com",
  nextReleaseNumber: 1001,
  releaseTargets: [],
};

/** Product Settings card for deployment branches (Live, Staging, Next) with optional
    auto-managed roll-ups and isolated `release-1xxx` staging targets. */
export function DeploymentBranchesCard({ product }: { product: Product }) {
  const deploy: ProductDeployConfig = {
    ...DEFAULT_DEPLOY,
    ...product.settings.deploy,
    releaseTargets: product.settings.deploy?.releaseTargets ?? [],
  };
  const [liveBranch, setLiveBranch] = useState(deploy.liveBranch);
  const [stagingBranch, setStagingBranch] = useState(deploy.stagingBranch);
  const [nextBranch, setNextBranch] = useState(deploy.nextBranch);
  const [endpointTemplate, setEndpointTemplate] = useState(
    deploy.endpointTemplate,
  );
  const [nextReleaseNumber, setNextReleaseNumber] = useState(
    String(deploy.nextReleaseNumber),
  );
  const { busy, error, run } = useAction();

  const saveDeploy = (patch: Partial<ProductDeployConfig>) =>
    run(() =>
      productApi.update(product.id, {
        settings: {
          deploy: {
            ...deploy,
            ...patch,
          },
        },
      }),
    );

  const dirty =
    liveBranch.trim() !== deploy.liveBranch ||
    stagingBranch.trim() !== deploy.stagingBranch ||
    nextBranch.trim() !== deploy.nextBranch ||
    endpointTemplate.trim() !== deploy.endpointTemplate ||
    Number(nextReleaseNumber) !== deploy.nextReleaseNumber;

  const saveBranches = () => {
    const parsedNum = Math.max(
      1000,
      Math.floor(Number(nextReleaseNumber) || 1001),
    );
    void saveDeploy({
      liveBranch: liveBranch.trim() || "main",
      stagingBranch: stagingBranch.trim() || "develop",
      nextBranch: nextBranch.trim() || "next",
      endpointTemplate:
        endpointTemplate.trim() || DEFAULT_DEPLOY.endpointTemplate,
      nextReleaseNumber: parsedNum,
    });
  };

  const createRelease = () =>
    void run(async () => {
      const res = await productApi.createReleaseTarget(product.id, {});
      setNextReleaseNumber(String(res.nextReleaseNumber));
    });

  return (
    <Section
      title="Deployment branches"
      help="Choose Live, Staging, and Next branches, and isolate releases when needed."
    >
      <label className="flex items-start gap-2.5 text-sm cursor-pointer">
        <input
          type="checkbox"
          checked={deploy.autoManage}
          disabled={!product.mayDecide || busy}
          onChange={(e) => void saveDeploy({ autoManage: e.target.checked })}
          className="mt-0.5"
        />
        <span>
          <span className="font-medium" style={{ color: "var(--b-pitch)" }}>
            Auto-manage deployment branches
          </span>
          <Muted className="block mt-0.5">
            Deploy defaults to <strong>{deploy.nextBranch}</strong> (one-way
            testing ground). Deploying to{" "}
            <strong>{deploy.stagingBranch}</strong> automatically rolls up into{" "}
            <strong>{deploy.nextBranch}</strong>; deploying to{" "}
            <strong>{deploy.liveBranch}</strong> rolls up into{" "}
            <strong>{deploy.stagingBranch}</strong> and{" "}
            <strong>{deploy.nextBranch}</strong>.
          </Muted>
        </span>
      </label>

      <div className="grid gap-3 sm:grid-cols-3 pt-1">
        <label className="block space-y-1">
          <span
            className="text-xs font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Live branch
          </span>
          <input
            value={liveBranch}
            disabled={!product.mayDecide}
            onChange={(e) => setLiveBranch(e.target.value)}
            placeholder="main"
            className={INPUT_CLASS}
          />
        </label>
        <label className="block space-y-1">
          <span
            className="text-xs font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Staging branch
          </span>
          <input
            value={stagingBranch}
            disabled={!product.mayDecide}
            onChange={(e) => setStagingBranch(e.target.value)}
            placeholder="develop"
            className={INPUT_CLASS}
          />
        </label>
        <label className="block space-y-1">
          <span
            className="text-xs font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Next branch
          </span>
          <input
            value={nextBranch}
            disabled={!product.mayDecide}
            onChange={(e) => setNextBranch(e.target.value)}
            placeholder="next"
            className={INPUT_CLASS}
          />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block space-y-1 sm:col-span-2">
          <span
            className="text-xs font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Staging endpoint template
          </span>
          <input
            value={endpointTemplate}
            disabled={!product.mayDecide}
            onChange={(e) => setEndpointTemplate(e.target.value)}
            placeholder="https://{branch}.staging.bolsterbuilt.com"
            className={INPUT_CLASS}
          />
        </label>
        <label className="block space-y-1">
          <span
            className="text-xs font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Next release #
          </span>
          <input
            type="number"
            min={1000}
            value={nextReleaseNumber}
            disabled={!product.mayDecide}
            onChange={(e) => setNextReleaseNumber(e.target.value)}
            className={INPUT_CLASS}
          />
        </label>
      </div>

      {product.mayDecide && dirty && (
        <div className="flex items-center gap-2">
          <Button kind="main" disabled={busy} onClick={saveBranches}>
            Save branches
          </Button>
          <Button
            kind="quiet"
            disabled={busy}
            onClick={() => {
              setLiveBranch(deploy.liveBranch);
              setStagingBranch(deploy.stagingBranch);
              setNextBranch(deploy.nextBranch);
              setEndpointTemplate(deploy.endpointTemplate);
              setNextReleaseNumber(String(deploy.nextReleaseNumber));
            }}
          >
            Reset
          </Button>
        </div>
      )}

      <div className="pt-3 border-t border-(--b-line-card) space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p
              className="text-xs font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Isolated release targets
            </p>
            <Muted className="block">
              Branch cleanly off {deploy.liveBranch} with a dedicated staging
              endpoint to isolate a single release from {deploy.nextBranch}.
            </Muted>
          </div>
          {product.mayDecide && (
            <Button icon="plus" disabled={busy} onClick={createRelease}>
              New release-{deploy.nextReleaseNumber}
            </Button>
          )}
        </div>

        {deploy.releaseTargets.length > 0 && (
          <ul className="divide-y divide-(--b-line-card)">
            {deploy.releaseTargets.map((target) => (
              <li
                key={target.id}
                className="py-2 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex flex-wrap items-center gap-2">
                  <Pill tone="info" icon="branch">
                    {target.branch}
                  </Pill>
                  {target.endpointUrl && (
                    <button
                      type="button"
                      onClick={() => void openExternalUrl(target.endpointUrl)}
                      className="text-xs hover:underline truncate"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      {target.endpointUrl}
                    </button>
                  )}
                </div>
                {product.mayDecide && (
                  <Button
                    kind="quiet"
                    icon="trash"
                    aria-label={`Remove ${target.name}`}
                    title={`Remove ${target.name}`}
                    disabled={busy}
                    onClick={() =>
                      void run(() =>
                        productApi.removeReleaseTarget(product.id, target.id),
                      )
                    }
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <ErrorText>{error}</ErrorText>
    </Section>
  );
}
