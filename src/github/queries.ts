/**
 * GitHub API query functions.
 *
 * Every exported `get*` function accepts an Octokit client, a
 * {@link CachedFetcher}, and a target (usually a {@link RepoRef}). Results
 * are cached per-scan so the same query is never issued twice.
 *
 * Error handling: 404s and non-rate-limited 403s are swallowed and return
 * safe defaults. Rate-limit 403s are always re-thrown.
 *
 */
import type { Octokit } from '@octokit/rest';
import type { CachedFetcher, RepoRef } from '../types/index.ts';

/** SPDX licence information from repository metadata. */
export type RepoLicense = {
	spdxId: string | null;
};

/** Secret scanning feature status. */
export type SecretScanningStatus = {
	status?: string;
};

/** Security and analysis feature flags from the repo API. */
export type SecurityAndAnalysis = {
	secretScanning?: SecretScanningStatus;
	secretScanningPushProtection?: SecretScanningStatus;
};

/** Repository visibility level. */
export type RepoVisibility = 'public' | 'private' | 'internal';

/** Core repository metadata fetched from the repos API. */
export type RepoMetadata = {
	'defaultBranch': string;
	'license': RepoLicense | null;
	'securityAndAnalysis': SecurityAndAnalysis | null;
	'archived': boolean;
	'deleteBranchOnMerge': boolean;
	'private': boolean;
	'visibility': RepoVisibility;
	'allowForking': boolean;
	'description': string | null;
	'topics': string[];
};

/** Branch protection settings for a specific branch. */
export type BranchProtection = {
	exists: boolean;
	requiredPullRequest: boolean;
	requiredApprovingReviewCount: number;
	allowsForcePushes: boolean;
	requiredStatusCheckContexts: string[];
	dismissStaleReviews: boolean;
	requireConversationResolution: boolean;
	enforceAdmins: boolean;
	requireLinearHistory: boolean;
	requireCodeOwnerReviews: boolean;
	requireSignedCommits: boolean;
};

/** CODEOWNERS validation result. */
export type CodeownersErrors = {
	checked: boolean;
	errorCount: number;
};

/** Summary of a repository ruleset. */
export type RepoRulesetSummary = {
	id: number;
	name: string;
	enforcement: string;
	target: string;
};

/** A custom property value assigned to a repository. */
export type CustomPropertyValue = {
	propertyName: string;
	value: string | string[] | null;
};

/** Organisation-level custom property definition. */
export type CustomPropertyDefinition = {
	propertyName: string;
	required: boolean;
};

/** Whether the repository has code scanning analyses. */
export type CodeScanningStatus = {
	checked: boolean;
	hasAnalyses: boolean;
};

/** Whether a SECURITY.md file exists in the repository. */
export type SecurityPolicyStatus = {
	present: boolean;
};

/** Normalised collaborator permission level. */
export type CollaboratorPermission = 'admin' | 'maintain' | 'write' | 'triage' | 'read';

/** A repository collaborator with their permission level. */
export type Collaborator = {
	login: string;
	permission: CollaboratorPermission;
};

/** Summary of a deployment environment's protection settings. */
export type EnvironmentSummary = {
	name: string;
	hasReviewers: boolean;
	hasBranchPolicy: boolean;
	hasWaitTimer: boolean;
};

/** Result of listing deployment environments. */
export type EnvironmentInventory = {
	checked: boolean;
	environments: EnvironmentSummary[];
};

/** Metadata for a repository secret (no value is exposed). */
export type SecretMetadata = {
	name: string;
	createdAt: string;
	updatedAt: string;
};

/** Which secret store a secret belongs to. */
export type SecretStore = 'actions' | 'dependabot' | 'codespaces';

/** Result of listing secrets from one store. */
export type SecretInventory = {
	store: SecretStore;
	checked: boolean;
	secrets: SecretMetadata[];
};

/** Private vulnerability reporting status. */
export type PrivateVulnerabilityReporting = {
	checked: boolean;
	enabled: boolean;
};

/** Summary of a self-hosted runner. */
export type RunnerSummary = {
	id: number;
	name: string;
	labels: string[];
};

/** Result of listing self-hosted runners. */
export type RunnerInventory = {
	checked: boolean;
	runners: RunnerSummary[];
};

/** Summary of a repository webhook. */
export type WebhookSummary = {
	id: number;
	url: string;
	insecureSsl: boolean;
};

/** Summary of a deploy key. */
export type DeployKeySummary = {
	id: number;
	title: string;
	readOnly: boolean;
};

/** Summary of a team with access to the repository. */
export type RepoTeamSummary = {
	slug: string;
	name: string;
	permission: string;
};

/** Result of listing teams with repository access. */
export type RepoTeamsResult = {
	checked: boolean;
	teams: RepoTeamSummary[];
};

/**
 * Fetch core repository metadata (default branch, visibility, topics, etc.).
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       The normalised repository metadata.
 */
export function getRepoMetadata(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<RepoMetadata> {
	return cache.fetch(
		`repo-metadata:${repo.owner}/${repo.name}`,
		() => fetchRepoMetadata(octokit, repo),
	);
}

/**
 * Fetch branch protection rules. Returns an "all off" default on 404/403.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @param branch  - Branch to inspect.
 * @returns       The protection settings, or the default when unavailable.
 */
export function getBranchProtection(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
	branch: string,
): Promise<BranchProtection> {
	return cache.fetch(
		`branch-protection:${repo.owner}/${repo.name}@${branch}`,
		() => fetchBranchProtection(octokit, repo, branch),
	);
}

/**
 * Check whether the repository has any code scanning analyses.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       Whether any analyses were found.
 */
export function getCodeScanningStatus(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<CodeScanningStatus> {
	return cache.fetch(
		`code-scanning:${repo.owner}/${repo.name}`,
		() => fetchCodeScanningStatus(octokit, repo),
	);
}

/**
 * Check for SECURITY.md in root, `.github/`, or `docs/`.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       Whether a policy file was found.
 */
export function getSecurityPolicyStatus(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<SecurityPolicyStatus> {
	return cache.fetch(
		`security-policy:${repo.owner}/${repo.name}`,
		() => fetchSecurityPolicyStatus(octokit, repo),
	);
}

/**
 * Fetch CODEOWNERS validation errors. Returns `checked: false` if no file exists.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       The validation outcome.
 */
export function getCodeownersErrors(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<CodeownersErrors> {
	return cache.fetch(
		`codeowners-errors:${repo.owner}/${repo.name}`,
		() => fetchCodeownersErrors(octokit, repo),
	);
}

/**
 * Check for a CODEOWNERS file in root, `.github/`, or `docs/`.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       Whether a CODEOWNERS file exists.
 */
export function getCodeownersFilePresent(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<boolean> {
	return cache.fetch(
		`codeowners-present:${repo.owner}/${repo.name}`,
		() => fetchCodeownersFilePresent(octokit, repo),
	);
}

/**
 * List repository rulesets. Returns `[]` on 404.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       Summaries of all rulesets, with their enforcement status.
 */
export function getRepoRulesets(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<RepoRulesetSummary[]> {
	return cache.fetch(
		`rulesets:${repo.owner}/${repo.name}`,
		() => fetchRepoRulesets(octokit, repo),
	);
}

/**
 * Fetch custom property values for a repository. Returns `null` if unavailable.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       The assigned property values.
 */
export function getRepoCustomPropertyValues(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<CustomPropertyValue[] | null> {
	return cache.fetch(
		`repo-property-values:${repo.owner}/${repo.name}`,
		() => fetchRepoCustomPropertyValues(octokit, repo),
	);
}

/**
 * Fetch the organisation-level custom property definitions. Returns `null` if unavailable.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param org     - Organisation login.
 * @returns       The property definitions.
 */
export function getOrgCustomPropertySchema(
	octokit: Octokit,
	cache: CachedFetcher,
	org: string,
): Promise<CustomPropertyDefinition[] | null> {
	return cache.fetch(
		`org-property-schema:${org}`,
		() => fetchOrgCustomPropertySchema(octokit, org),
	);
}

/**
 * Cache-key prefixes for org-scoped queries used by repo rules. During a
 * fleet scan these keys are routed to a shared parent cache so the data is
 * fetched once for the whole organisation instead of once per repository.
 */
export const ORG_SCOPED_CACHE_PREFIXES = [ 'org-property-schema:' ] as const;

/** GitHub Actions permission settings for a repository. */
export type ActionsPermissions = {
	checked: boolean;
	enabled: boolean;
	allowedActions: 'all' | 'local_only' | 'selected' | null;
};

/** Default GITHUB_TOKEN permissions and PR approval setting. */
export type DefaultWorkflowPermissions = {
	checked: boolean;
	defaultPermissions: 'read' | 'write' | null;
	canApprovePullRequestReviews: boolean;
};

/**
 * Fetch GitHub Actions permissions for a repository.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       The effective policy for the repository.
 */
export function getActionsPermissions(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<ActionsPermissions> {
	return cache.fetch(
		`actions-permissions:${repo.owner}/${repo.name}`,
		() => fetchActionsPermissions(octokit, repo),
	);
}

/**
 * Fetch default GITHUB_TOKEN permissions for workflows.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       Token defaults reported by the API.
 */
export function getDefaultWorkflowPermissions(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<DefaultWorkflowPermissions> {
	return cache.fetch(
		`default-workflow-permissions:${repo.owner}/${repo.name}`,
		() => fetchDefaultWorkflowPermissions(octokit, repo),
	);
}

/**
 * Check whether Dependabot security updates are enabled.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       Whether security updates are enabled.
 */
export function getAutomatedSecurityFixesEnabled(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<boolean> {
	return cache.fetch(
		`automated-security-fixes:${repo.owner}/${repo.name}`,
		() => fetchAutomatedSecurityFixesEnabled(octokit, repo),
	);
}

/**
 * List collaborators with direct access to the repository.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       Each user with direct access and their permissions.
 */
export function getDirectCollaborators(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<Collaborator[]> {
	return cache.fetch(
		`collaborators-direct:${repo.owner}/${repo.name}`,
		() => fetchCollaborators(octokit, repo, 'direct'),
	);
}

/**
 * List outside collaborators on the repository.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       Each outside user and their permissions.
 */
export function getOutsideCollaborators(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<Collaborator[]> {
	return cache.fetch(
		`collaborators-outside:${repo.owner}/${repo.name}`,
		() => fetchCollaborators(octokit, repo, 'outside'),
	);
}

/**
 * List deployment environments with their protection settings.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       The environment summaries.
 */
export function getEnvironments(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<EnvironmentInventory> {
	return cache.fetch(
		`environments:${repo.owner}/${repo.name}`,
		() => fetchEnvironments(octokit, repo),
	);
}

/**
 * Count the total number of branches in the repository.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       The number of branches.
 */
export function getBranchCount(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<number> {
	return cache.fetch(
		`branch-count:${repo.owner}/${repo.name}`,
		() => fetchBranchCount(octokit, repo),
	);
}

/**
 * List GitHub Actions secrets (metadata only, no values).
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       The secret inventory.
 */
export function getActionsSecrets(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<SecretInventory> {
	return cache.fetch(
		`secrets-actions:${repo.owner}/${repo.name}`,
		() => fetchActionsSecrets(octokit, repo),
	);
}

/**
 * List Dependabot secrets (metadata only, no values).
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       The secret inventory.
 */
export function getDependabotSecrets(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<SecretInventory> {
	return cache.fetch(
		`secrets-dependabot:${repo.owner}/${repo.name}`,
		() => fetchDependabotSecrets(octokit, repo),
	);
}

/**
 * List Codespaces secrets (metadata only, no values).
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       The secret inventory.
 */
export function getCodespacesSecrets(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<SecretInventory> {
	return cache.fetch(
		`secrets-codespaces:${repo.owner}/${repo.name}`,
		() => fetchCodespacesSecrets(octokit, repo),
	);
}

/**
 * Check whether private vulnerability reporting is enabled.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       Whether the feature is enabled.
 */
export function getPrivateVulnerabilityReporting(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<PrivateVulnerabilityReporting> {
	return cache.fetch(
		`pvr:${repo.owner}/${repo.name}`,
		() => fetchPrivateVulnerabilityReporting(octokit, repo),
	);
}

/**
 * List self-hosted runners registered on the repository.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       The runner inventory.
 */
export function getRepoRunners(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<RunnerInventory> {
	return cache.fetch(
		`runners:${repo.owner}/${repo.name}`,
		() => fetchRepoRunners(octokit, repo),
	);
}

/**
 * List repository webhooks with URL and SSL verification status.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       The webhook summaries.
 */
export function getRepoWebhooks(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<WebhookSummary[]> {
	return cache.fetch(
		`webhooks:${repo.owner}/${repo.name}`,
		() => fetchRepoWebhooks(octokit, repo),
	);
}

/**
 * List deploy keys with their read-only status.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       The deploy key summaries.
 */
export function getDeployKeys(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<DeployKeySummary[]> {
	return cache.fetch(
		`deploy-keys:${repo.owner}/${repo.name}`,
		() => fetchDeployKeys(octokit, repo),
	);
}

/**
 * List teams with access to the repository and their permission levels.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param repo    - Target repository.
 * @returns       The team access summary.
 */
export function getRepoTeams(
	octokit: Octokit,
	cache: CachedFetcher,
	repo: RepoRef,
): Promise<RepoTeamsResult> {
	return cache.fetch(
		`repo-teams:${repo.owner}/${repo.name}`,
		() => fetchRepoTeams(octokit, repo),
	);
}

/**
 * Organisation settings from the orgs API.
 *
 * The privileged fields are only returned when the token belongs to an
 * organisation owner; for other tokens they are `undefined` (never a
 * default), so rules can skip instead of reporting a false pass/fail.
 */
export type OrgMetadata = {
	login: string;

	/** Public repository count (`null` when absent from the payload). */
	publicRepos: number | null;

	/** Private repository count visible to the token (`null` when absent). */
	totalPrivateRepos: number | null;
	twoFactorRequirementEnabled?: boolean;
	defaultRepositoryPermission?: string;
	membersCanCreatePublicRepositories?: boolean;
	membersCanForkPrivateRepositories?: boolean;
	membersCanChangeRepoVisibility?: boolean;
	membersCanDeleteRepositories?: boolean;
	membersCanInviteOutsideCollaborators?: boolean;
	membersCanDeleteIssues?: boolean;
	membersCanCreatePages?: boolean;
	membersCanCreatePublicPages?: boolean;
	webCommitSignoffRequired?: boolean;
	deployKeysEnabledForRepositories?: boolean;
	dependabotAlertsEnabledForNewRepos?: boolean;
	dependabotSecurityUpdatesEnabledForNewRepos?: boolean;
	secretScanningEnabledForNewRepos?: boolean;
	secretScanningPushProtectionEnabledForNewRepos?: boolean;
};

/** Organisation-level GitHub Actions permission settings. */
export type OrgActionsPermissions = {
	checked: boolean;
	enabledRepositories: 'all' | 'selected' | 'none' | null;
	allowedActions: 'all' | 'local_only' | 'selected' | null;
};

/** Organisation-level default GITHUB_TOKEN permissions and PR approval setting. */
export type OrgWorkflowPermissions = {
	checked: boolean;
	defaultPermissions: 'read' | 'write' | null;
	canApprovePullRequestReviews: boolean;
};

/** Result of listing organisation webhooks. */
export type OrgWebhookInventory = {
	checked: boolean;
	hooks: WebhookSummary[];
};

/** Organisation-level allowed-actions configuration (when `allowed_actions` is `'selected'`). */
export type OrgAllowedActions = {
	checked: boolean;
	githubOwnedAllowed: boolean;
	verifiedAllowed: boolean;
	patternsAllowed: string[];
};

/** Organisation policy for when fork PR workflows require maintainer approval. */
export type OrgForkPrApproval = {
	checked: boolean;
	approvalPolicy: string | null;
};

/** Organisation settings for fork PR workflows on private repositories. */
export type OrgPrivateForkPrWorkflows = {
	checked: boolean;
	runWorkflowsFromForkPullRequests: boolean;
	sendWriteTokensToWorkflows: boolean;
	sendSecretsAndVariables: boolean;
	requireApprovalForForkPrWorkflows: boolean;
};

/**
 * Fetch organisation settings (2FA policy, member permissions, security defaults).
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param org     - Organisation login.
 * @returns       The normalised organisation settings.
 */
export function getOrgMetadata(
	octokit: Octokit,
	cache: CachedFetcher,
	org: string,
): Promise<OrgMetadata> {
	return cache.fetch(
		`org-metadata:${org}`,
		() => fetchOrgMetadata(octokit, org),
	);
}

/**
 * Fetch organisation-level GitHub Actions permissions. Returns `checked: false` on 404/403.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param org     - Organisation login.
 * @returns       The effective policy for the organisation.
 */
export function getOrgActionsPermissions(
	octokit: Octokit,
	cache: CachedFetcher,
	org: string,
): Promise<OrgActionsPermissions> {
	return cache.fetch(
		`org-actions-permissions:${org}`,
		() => fetchOrgActionsPermissions(octokit, org),
	);
}

/**
 * Fetch organisation-level default workflow permissions. Returns `checked: false` on 404/403.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param org     - Organisation login.
 * @returns       Token defaults reported by the API.
 */
export function getOrgDefaultWorkflowPermissions(
	octokit: Octokit,
	cache: CachedFetcher,
	org: string,
): Promise<OrgWorkflowPermissions> {
	return cache.fetch(
		`org-default-workflow-permissions:${org}`,
		() => fetchOrgDefaultWorkflowPermissions(octokit, org),
	);
}

/**
 * List organisation webhooks. Returns `checked: false` on 404/403 (admin-only endpoint).
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param org     - Organisation login.
 * @returns       The webhook inventory.
 */
export function getOrgWebhooks(
	octokit: Octokit,
	cache: CachedFetcher,
	org: string,
): Promise<OrgWebhookInventory> {
	return cache.fetch(
		`org-webhooks:${org}`,
		() => fetchOrgWebhooks(octokit, org),
	);
}

/**
 * Fetch the organisation allowed-actions configuration. Returns `checked: false` on 404/403/409.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param org     - Organisation login.
 * @returns       The allowed-actions selection.
 */
export function getOrgAllowedActions(
	octokit: Octokit,
	cache: CachedFetcher,
	org: string,
): Promise<OrgAllowedActions> {
	return cache.fetch(
		`org-allowed-actions:${org}`,
		() => fetchOrgAllowedActions(octokit, org),
	);
}

/**
 * Fetch the fork PR contributor approval policy. Returns `checked: false` on 404/403.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param org     - Organisation login.
 * @returns       The approval policy.
 */
export function getOrgForkPrApproval(
	octokit: Octokit,
	cache: CachedFetcher,
	org: string,
): Promise<OrgForkPrApproval> {
	return cache.fetch(
		`org-fork-pr-approval:${org}`,
		() => fetchOrgForkPrApproval(octokit, org),
	);
}

/**
 * Fetch fork PR workflow settings for private repos. Returns `checked: false` on 404/403.
 *
 * @param octokit - Authenticated Octokit client.
 * @param cache   - Per-scan cache that deduplicates GitHub API calls.
 * @param org     - Organisation login.
 * @returns       The private-fork workflow settings.
 */
export function getOrgPrivateForkPrWorkflows(
	octokit: Octokit,
	cache: CachedFetcher,
	org: string,
): Promise<OrgPrivateForkPrWorkflows> {
	return cache.fetch(
		`org-private-fork-pr-workflows:${org}`,
		() => fetchOrgPrivateForkPrWorkflows(octokit, org),
	);
}

/** Minimal repository entry from the org repository listing. */
export type OrgRepoListing = {
	owner: string;
	name: string;
	archived: boolean;
	fork: boolean;
	visibility: RepoVisibility;
};

/**
 * Stream every repository of an organisation, one page at a time.
 *
 * Uses `paginate.iterator` so consumers can start scanning before the
 * full listing is fetched. Not cached — the listing is a one-shot stream.
 * Errors (including rate limits) propagate to the caller.
 *
 * @param  octokit - Authenticated Octokit client.
 * @param  org     - Organisation login.
 * @yields One listing per repository.
 */
export async function *listOrgRepos(
	octokit: Octokit,
	org: string,
): AsyncGenerator<OrgRepoListing> {
	const pages = octokit.paginate.iterator(octokit.rest.repos.listForOrg, {
		org,
		per_page: 100,
		type: 'all',
	});

	for await (const { data } of pages) {
		for (const repo of data) {
			yield {
				owner: repo.owner?.login ?? org,
				name: repo.name,
				archived: repo.archived === true,
				fork: repo.fork === true,
				visibility: toVisibility(repo.visibility, repo.private === true),
			};
		}
	}
}

/**
 * Fetch repository metadata from the repos API.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       The normalised repository metadata.
 */
async function fetchRepoMetadata(octokit: Octokit, repo: RepoRef): Promise<RepoMetadata> {
	const response = await octokit.rest.repos.get({
		owner: repo.owner,
		repo: repo.name,
	});
	const data = response.data;

	return {
		'defaultBranch': data.default_branch,
		'license': data.license ?
			{ spdxId: data.license.spdx_id ?? null } :
			null,
		'securityAndAnalysis': data.security_and_analysis ?
			{
				secretScanning: data.security_and_analysis.secret_scanning ?? undefined,
				secretScanningPushProtection:
					data.security_and_analysis.secret_scanning_push_protection ?? undefined,
			} :
			null,
		'archived': data.archived === true,
		'deleteBranchOnMerge': data.delete_branch_on_merge === true,
		'private': data.private === true,
		'visibility': toVisibility(data.visibility, data.private === true),
		'allowForking': data.allow_forking === true,
		'description': data.description ?? null,
		'topics': data.topics ?? [],
	};
}

/**
 * Normalise the API visibility string, falling back to the private flag.
 *
 * @param raw       - Raw API object to convert.
 * @param isPrivate - Whether the repository is private.
 * @returns         The normalised visibility.
 */
function toVisibility(raw: string | undefined, isPrivate: boolean): RepoVisibility {
	if (raw === 'public' || raw === 'private' || raw === 'internal') {
		return raw;
	}

	return isPrivate ?
		'private' :
		'public';
}

/**
 * Fetch branch protection, returning the "all off" default on 404/403.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @param branch  - Branch to inspect.
 * @returns       The protection settings, or the default when unavailable.
 */
async function fetchBranchProtection(
	octokit: Octokit,
	repo: RepoRef,
	branch: string,
): Promise<BranchProtection> {
	try {
		const response = await octokit.rest.repos.getBranchProtection({
			owner: repo.owner,
			repo: repo.name,
			branch,
		});
		const data = response.data;
		const prReview = data.required_pull_request_reviews;
		const allowsForce = data.allow_force_pushes?.enabled === true;
		const checks = data.required_status_checks?.contexts ?? [];

		return {
			exists: true,
			requiredPullRequest: Boolean(prReview),
			requiredApprovingReviewCount: prReview?.required_approving_review_count ?? 0,
			allowsForcePushes: allowsForce,
			requiredStatusCheckContexts: checks,
			dismissStaleReviews: prReview?.dismiss_stale_reviews === true,
			requireConversationResolution:
				data.required_conversation_resolution?.enabled === true,
			enforceAdmins: data.enforce_admins?.enabled === true,
			requireLinearHistory: data.required_linear_history?.enabled === true,
			requireCodeOwnerReviews: prReview?.require_code_owner_reviews === true,
			requireSignedCommits: data.required_signatures?.enabled === true,
		};
	} catch (err: unknown) {
		if (isHttpStatus(err, 404) || isForbiddenNotRateLimited(err)) {
			return {
				exists: false,
				requiredPullRequest: false,
				requiredApprovingReviewCount: 0,
				allowsForcePushes: true,
				requiredStatusCheckContexts: [],
				dismissStaleReviews: false,
				requireConversationResolution: false,
				enforceAdmins: false,
				requireLinearHistory: false,
				requireCodeOwnerReviews: false,
				requireSignedCommits: false,
			};
		}
		throw err;
	}
}

/**
 * Fetch CODEOWNERS validation errors from the codeowners API.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       The validation outcome.
 */
function fetchCodeownersErrors(
	octokit: Octokit,
	repo: RepoRef,
): Promise<CodeownersErrors> {
	return guarded(
		async () => {
			const response = await octokit.rest.repos.codeownersErrors({
				owner: repo.owner,
				repo: repo.name,
			});

			return { checked: true, errorCount: response.data.errors.length };
		},
		{ checked: false, errorCount: 0 },
		{ catch404Only: true },
	);
}

/**
 * Check the standard CODEOWNERS locations for an existing file.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       Whether a CODEOWNERS file exists.
 */
async function fetchCodeownersFilePresent(
	octokit: Octokit,
	repo: RepoRef,
): Promise<boolean> {
	const candidates = [
		'CODEOWNERS',
		'.github/CODEOWNERS',
		'docs/CODEOWNERS',
	];

	for (const path of candidates) {
		const found = await getContentExists(octokit, repo, path);

		if (found) {
			return true;
		}
	}

	return false;
}

/**
 * Fetch repository rulesets, tolerating missing access as an empty list.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       Summaries of all rulesets, with their enforcement status.
 */
function fetchRepoRulesets(
	octokit: Octokit,
	repo: RepoRef,
): Promise<RepoRulesetSummary[]> {
	return guarded(
		async () => {
			const response = await octokit.rest.repos.getRepoRulesets({
				owner: repo.owner,
				repo: repo.name,
			});

			return response.data.map(toRulesetSummary);
		},
		[],
		{ catch404Only: true },
	);
}

/**
 * Fetch custom property values assigned to the repository.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       The assigned property values.
 */
function fetchRepoCustomPropertyValues(
	octokit: Octokit,
	repo: RepoRef,
): Promise<CustomPropertyValue[] | null> {
	return guarded(
		async () => {
			const api = octokit.rest.repos;
			const response = await api.customPropertiesForReposGetRepositoryValues({
				owner: repo.owner,
				repo: repo.name,
			});

			return response.data.map(toPropertyValue);
		},
		null,
	);
}

/**
 * Fetch the organisation-level custom property definitions.
 *
 * @param octokit - Authenticated Octokit client.
 * @param org     - Organisation login.
 * @returns       The property definitions.
 */
function fetchOrgCustomPropertySchema(
	octokit: Octokit,
	org: string,
): Promise<CustomPropertyDefinition[] | null> {
	return guarded(
		async () => {
			const api = octokit.rest.orgs;
			const response = await api.customPropertiesForReposGetOrganizationDefinitions({ org });

			return response.data.map(toPropertyDefinition);
		},
		null,
	);
}

/**
 * Fetch organisation settings from the orgs API.
 *
 * @param octokit - Authenticated Octokit client.
 * @param org     - Organisation login.
 * @returns       The normalised organisation settings.
 */
async function fetchOrgMetadata(octokit: Octokit, org: string): Promise<OrgMetadata> {
	const response = await octokit.rest.orgs.get({ org });
	const data = response.data;

	return {
		login: data.login,
		publicRepos: data.public_repos ?? null,
		totalPrivateRepos: data.total_private_repos ?? null,
		twoFactorRequirementEnabled: toOptionalBoolean(data.two_factor_requirement_enabled),
		defaultRepositoryPermission: data.default_repository_permission ?? undefined,
		membersCanCreatePublicRepositories:
			toOptionalBoolean(data.members_can_create_public_repositories),
		membersCanForkPrivateRepositories:
			toOptionalBoolean(data.members_can_fork_private_repositories),
		membersCanChangeRepoVisibility:
			toOptionalBoolean(data.members_can_change_repo_visibility),
		membersCanDeleteRepositories:
			toOptionalBoolean(data.members_can_delete_repositories),
		membersCanInviteOutsideCollaborators:
			toOptionalBoolean(data.members_can_invite_outside_collaborators),
		membersCanDeleteIssues: toOptionalBoolean(data.members_can_delete_issues),
		membersCanCreatePages: toOptionalBoolean(data.members_can_create_pages),
		membersCanCreatePublicPages: toOptionalBoolean(data.members_can_create_public_pages),
		webCommitSignoffRequired: toOptionalBoolean(data.web_commit_signoff_required),
		deployKeysEnabledForRepositories:
			toOptionalBoolean(data.deploy_keys_enabled_for_repositories),
		dependabotAlertsEnabledForNewRepos:
			toOptionalBoolean(data.dependabot_alerts_enabled_for_new_repositories),
		dependabotSecurityUpdatesEnabledForNewRepos:
			toOptionalBoolean(data.dependabot_security_updates_enabled_for_new_repositories),
		secretScanningEnabledForNewRepos:
			toOptionalBoolean(data.secret_scanning_enabled_for_new_repositories),
		secretScanningPushProtectionEnabledForNewRepos:
			toOptionalBoolean(data.secret_scanning_push_protection_enabled_for_new_repositories),
	};
}

/**
 * Collapse `null` and `undefined` into a single optional boolean.
 *
 * @param value - Value to normalise.
 * @returns     The boolean, or `undefined`.
 */
function toOptionalBoolean(value: boolean | null | undefined): boolean | undefined {
	return typeof value === 'boolean' ?
		value :
		undefined;
}

/**
 * Fetch organisation-level Actions permission settings.
 *
 * @param octokit - Authenticated Octokit client.
 * @param org     - Organisation login.
 * @returns       The effective policy for the organisation.
 */
function fetchOrgActionsPermissions(
	octokit: Octokit,
	org: string,
): Promise<OrgActionsPermissions> {
	return guarded(
		async () => {
			const api = octokit.rest.actions;
			const response = await api.getGithubActionsPermissionsOrganization({ org });

			return {
				checked: true,
				enabledRepositories: response.data.enabled_repositories ?? null,
				allowedActions: response.data.allowed_actions ?? null,
			};
		},
		{
			checked: false, enabledRepositories: null, allowedActions: null,
		},
	);
}

/**
 * Fetch the organisation default `GITHUB_TOKEN` workflow permissions.
 *
 * @param octokit - Authenticated Octokit client.
 * @param org     - Organisation login.
 * @returns       Token defaults reported by the API.
 */
function fetchOrgDefaultWorkflowPermissions(
	octokit: Octokit,
	org: string,
): Promise<OrgWorkflowPermissions> {
	return guarded(
		async () => {
			const api = octokit.rest.actions;
			const response = await api.getGithubActionsDefaultWorkflowPermissionsOrganization({
				org,
			});

			return {
				checked: true,
				defaultPermissions: response.data.default_workflow_permissions ?? null,
				canApprovePullRequestReviews:
					response.data.can_approve_pull_request_reviews === true,
			};
		},
		{
			checked: false, defaultPermissions: null, canApprovePullRequestReviews: false,
		},
	);
}

/**
 * Fetch the organisation allowed-actions selection.
 *
 * @param octokit - Authenticated Octokit client.
 * @param org     - Organisation login.
 * @returns       The allowed-actions selection.
 */
function fetchOrgAllowedActions(
	octokit: Octokit,
	org: string,
): Promise<OrgAllowedActions> {
	return guarded(
		async () => {
			const api = octokit.rest.actions;
			const response = await api.getAllowedActionsOrganization({ org });

			return {
				checked: true,
				githubOwnedAllowed: response.data.github_owned_allowed === true,
				verifiedAllowed: response.data.verified_allowed === true,
				patternsAllowed: response.data.patterns_allowed ?? [],
			};
		},
		{
			checked: false,
			githubOwnedAllowed: false,
			verifiedAllowed: false,
			patternsAllowed: [],
		},

		// 409: allowed-actions config does not apply (policy is not 'selected').
		{ catch409: true },
	);
}

/**
 * Fetch the fork pull request approval policy for the organisation.
 *
 * @param octokit - Authenticated Octokit client.
 * @param org     - Organisation login.
 * @returns       The approval policy.
 */
function fetchOrgForkPrApproval(
	octokit: Octokit,
	org: string,
): Promise<OrgForkPrApproval> {
	return guarded(
		async () => {
			const response = await octokit.request(
				'GET /orgs/{org}/actions/permissions/fork-pr-contributor-approval',
				{ org },
			);
			const data = response.data as { approval_policy?: string; };

			return { checked: true, approvalPolicy: data.approval_policy ?? null };
		},
		{ checked: false, approvalPolicy: null },
	);
}

/**
 * Raw private-fork workflow settings from the API response.
 */
type RawPrivateForkPrWorkflows = {
	run_workflows_from_fork_pull_requests?: boolean;
	send_write_tokens_to_workflows?: boolean;
	send_secrets_and_variables?: boolean;
	require_approval_for_fork_pr_workflows?: boolean;
};

/**
 * Fetch workflow settings for private repository forks.
 *
 * @param octokit - Authenticated Octokit client.
 * @param org     - Organisation login.
 * @returns       The private-fork workflow settings.
 */
function fetchOrgPrivateForkPrWorkflows(
	octokit: Octokit,
	org: string,
): Promise<OrgPrivateForkPrWorkflows> {
	return guarded(
		async () => {
			const response = await octokit.request(
				'GET /orgs/{org}/actions/permissions/fork-pr-workflows-private-repos',
				{ org },
			);
			const data = response.data as RawPrivateForkPrWorkflows;

			return {
				checked: true,
				runWorkflowsFromForkPullRequests:
					data.run_workflows_from_fork_pull_requests === true,
				sendWriteTokensToWorkflows:
					data.send_write_tokens_to_workflows === true,
				sendSecretsAndVariables:
					data.send_secrets_and_variables === true,
				requireApprovalForForkPrWorkflows:
					data.require_approval_for_fork_pr_workflows === true,
			};
		},
		{
			checked: false,
			runWorkflowsFromForkPullRequests: false,
			sendWriteTokensToWorkflows: false,
			sendSecretsAndVariables: false,
			requireApprovalForForkPrWorkflows: false,
		},
	);
}

/**
 * Fetch organisation webhooks and summarise their delivery security.
 *
 * @param octokit - Authenticated Octokit client.
 * @param org     - Organisation login.
 * @returns       The webhook inventory.
 */
function fetchOrgWebhooks(octokit: Octokit, org: string): Promise<OrgWebhookInventory> {
	const ep = octokit.rest.orgs.listWebhooks;

	return guarded(
		async () => ({
			checked: true,
			hooks: await paginateOrg(octokit, org, ep, toWebhookSummary),
		}),
		{ checked: false, hooks: [] },
	);
}

/**
 * Fetch code scanning analyses, mapping missing access to "not enabled".
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       Whether any analyses were found.
 */
async function fetchCodeScanningStatus(
	octokit: Octokit,
	repo: RepoRef,
): Promise<CodeScanningStatus> {
	try {
		const response = await octokit.rest.codeScanning.listRecentAnalyses({
			owner: repo.owner,
			repo: repo.name,
			per_page: 1,
		});

		return { checked: true, hasAnalyses: response.data.length > 0 };
	} catch (err: unknown) {
		if (isHttpStatus(err, 404)) {
			return { checked: true, hasAnalyses: false };
		}
		if (isForbiddenNotRateLimited(err)) {
			return { checked: false, hasAnalyses: false };
		}
		throw err;
	}
}

/**
 * Check the standard locations for a security policy file.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       Whether a policy file was found.
 */
async function fetchSecurityPolicyStatus(
	octokit: Octokit,
	repo: RepoRef,
): Promise<SecurityPolicyStatus> {
	const candidates = [
		'SECURITY.md',
		'.github/SECURITY.md',
		'docs/SECURITY.md',
	];

	for (const path of candidates) {
		const found = await getContentExists(octokit, repo, path);

		if (found) {
			return { present: true };
		}
	}

	return { present: false };
}

/**
 * Check whether a file exists in the repository via the contents API.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @param path    - File path within the repository.
 * @returns       True when the file exists.
 */
async function getContentExists(octokit: Octokit, repo: RepoRef, path: string): Promise<boolean> {
	try {
		await octokit.rest.repos.getContent({
			owner: repo.owner,
			repo: repo.name,
			path,
		});

		return true;
	} catch (err: unknown) {
		if (isHttpStatus(err, 404)) {
			return false;
		}
		throw err;
	}
}

/**
 * Fetch repository-level Actions permission settings.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       The effective policy for the repository.
 */
async function fetchActionsPermissions(
	octokit: Octokit,
	repo: RepoRef,
): Promise<ActionsPermissions> {
	try {
		const response = await octokit.rest.actions.getGithubActionsPermissionsRepository({
			owner: repo.owner,
			repo: repo.name,
		});

		return {
			checked: true,
			enabled: response.data.enabled === true,
			allowedActions: response.data.allowed_actions ?? null,
		};
	} catch (err: unknown) {
		if (isHttpStatus(err, 404)) {
			return {
				checked: true,
				enabled: false,
				allowedActions: null,
			};
		}
		if (isForbiddenNotRateLimited(err)) {
			return {
				checked: false,
				enabled: false,
				allowedActions: null,
			};
		}
		throw err;
	}
}

/**
 * Fetch the repository default `GITHUB_TOKEN` workflow permissions.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       Token defaults reported by the API.
 */
function fetchDefaultWorkflowPermissions(
	octokit: Octokit,
	repo: RepoRef,
): Promise<DefaultWorkflowPermissions> {
	return guarded(
		async () => {
			const api = octokit.rest.actions;
			const response = await api.getGithubActionsDefaultWorkflowPermissionsRepository({
				owner: repo.owner,
				repo: repo.name,
			});

			return {
				checked: true,
				defaultPermissions: response.data.default_workflow_permissions ?? null,
				canApprovePullRequestReviews:
					response.data.can_approve_pull_request_reviews === true,
			};
		},
		{
			checked: false, defaultPermissions: null, canApprovePullRequestReviews: false,
		},
	);
}

/**
 * Check whether Dependabot security updates are enabled.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       Whether security updates are enabled.
 */
function fetchAutomatedSecurityFixesEnabled(
	octokit: Octokit,
	repo: RepoRef,
): Promise<boolean> {
	return guarded(
		async () => {
			const response = await octokit.rest.repos.checkAutomatedSecurityFixes({
				owner: repo.owner,
				repo: repo.name,
			});

			return response.data.enabled === true;
		},
		false,
		{ catch404Only: true },
	);
}

/**
 * Fetch direct collaborators with their permission levels.
 *
 * @param octokit     - Authenticated Octokit client.
 * @param repo        - Target repository.
 * @param affiliation - Affiliation filter passed to the API.
 * @returns           The direct collaborators.
 */
function fetchCollaborators(
	octokit: Octokit,
	repo: RepoRef,
	affiliation: 'direct' | 'outside',
): Promise<Collaborator[]> {
	return guarded(
		async () => {
			const data = await octokit.paginate(
				octokit.rest.repos.listCollaborators,
				{
					owner: repo.owner, repo: repo.name, affiliation, per_page: 100,
				},
			);

			return data.map(toCollaborator);
		},
		[],
	);
}

/**
 * Fetch deployment environments and their protection rules.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       The environment summaries.
 */
function fetchEnvironments(
	octokit: Octokit,
	repo: RepoRef,
): Promise<EnvironmentInventory> {
	return guarded(
		async () => {
			const response = await octokit.rest.repos.getAllEnvironments({
				owner: repo.owner,
				repo: repo.name,
				per_page: 100,
			});
			const list = response.data.environments ?? [];

			return { checked: true, environments: list.map(toEnvironmentSummary) };
		},
		{ checked: false, environments: [] },
	);
}

/**
 * Count the branches on the repository.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       The number of branches.
 */
async function fetchBranchCount(octokit: Octokit, repo: RepoRef): Promise<number> {
	const data = await octokit.paginate(octokit.rest.repos.listBranches, {
		owner: repo.owner,
		repo: repo.name,
		per_page: 100,
	});

	return data.length;
}

/**
 * Fetch secret metadata from a single store (Actions, Dependabot, or Codespaces).
 *
 * @param octokit  - Authenticated Octokit client.
 * @param repo     - Target repository.
 * @param store    - Which secret store to query.
 * @param endpoint - Paginating endpoint for the store.
 * @returns        Names and timestamps of the secrets, or a `checked: false` fallback.
 */
function fetchSecretInventory(
	octokit: Octokit,
	repo: RepoRef,
	store: SecretStore,
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	endpoint: any,
): Promise<SecretInventory> {
	return guarded(
		async () => ({
			store,
			checked: true,
			secrets: await paginateRepo(octokit, repo, endpoint, toSecretMetadata),
		}),
		{
			store, checked: false, secrets: [],
		},
	);
}

/**
 * Fetch Actions secret metadata for the repository.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       The secret inventory.
 */
function fetchActionsSecrets(octokit: Octokit, repo: RepoRef): Promise<SecretInventory> {
	return fetchSecretInventory(octokit, repo, 'actions', octokit.rest.actions.listRepoSecrets);
}

/**
 * Fetch Dependabot secret metadata for the repository.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       The secret inventory.
 */
function fetchDependabotSecrets(octokit: Octokit, repo: RepoRef): Promise<SecretInventory> {
	const ep = octokit.rest.dependabot.listRepoSecrets;

	return fetchSecretInventory(octokit, repo, 'dependabot', ep);
}

/**
 * Fetch Codespaces secret metadata for the repository.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       The secret inventory.
 */
function fetchCodespacesSecrets(octokit: Octokit, repo: RepoRef): Promise<SecretInventory> {
	const ep = octokit.rest.codespaces.listRepoSecrets;

	return fetchSecretInventory(octokit, repo, 'codespaces', ep);
}

/** Raw secret entry from the API response. */
type RawSecret = {
	name: string;
	created_at: string;
	updated_at: string;
};

/**
 * Convert a raw secret entry into {@link SecretMetadata}.
 *
 * @param raw - Raw API object to convert.
 * @returns   The converted entry.
 */
function toSecretMetadata(raw: RawSecret): SecretMetadata {
	return {
		name: raw.name,
		createdAt: raw.created_at,
		updatedAt: raw.updated_at,
	};
}

/**
 * Check whether private vulnerability reporting is enabled.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       Whether the feature is enabled.
 */
function fetchPrivateVulnerabilityReporting(
	octokit: Octokit,
	repo: RepoRef,
): Promise<PrivateVulnerabilityReporting> {
	return guarded(
		async () => {
			const response = await octokit.request(
				'GET /repos/{owner}/{repo}/private-vulnerability-reporting',
				{ owner: repo.owner, repo: repo.name },
			);
			const data = response.data as { enabled?: boolean; };

			return { checked: true, enabled: data.enabled === true };
		},
		{ checked: false, enabled: false },
	);
}

/**
 * Fetch self-hosted runners registered on the repository.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       The runner inventory.
 */
function fetchRepoRunners(octokit: Octokit, repo: RepoRef): Promise<RunnerInventory> {
	const ep = octokit.rest.actions.listSelfHostedRunnersForRepo;

	return guarded(
		async () => ({
			checked: true,
			runners: await paginateRepo(octokit, repo, ep, toRunnerSummary),
		}),
		{ checked: false, runners: [] },
	);
}

/**
 * Fetch repository webhooks with their delivery security settings.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       The webhook summaries.
 */
function fetchRepoWebhooks(octokit: Octokit, repo: RepoRef): Promise<WebhookSummary[]> {
	return guarded(
		() => paginateRepo(octokit, repo, octokit.rest.repos.listWebhooks, toWebhookSummary),
		[],
	);
}

/**
 * Fetch deploy keys registered on the repository.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       The deploy key summaries.
 */
function fetchDeployKeys(octokit: Octokit, repo: RepoRef): Promise<DeployKeySummary[]> {
	return guarded(
		() => paginateRepo(octokit, repo, octokit.rest.repos.listDeployKeys, toDeployKeySummary),
		[],
	);
}

/**
 * Fetch teams granted access to the repository.
 *
 * @param octokit - Authenticated Octokit client.
 * @param repo    - Target repository.
 * @returns       The team access summary.
 */
function fetchRepoTeams(octokit: Octokit, repo: RepoRef): Promise<RepoTeamsResult> {
	const ep = octokit.rest.repos.listTeams;

	return guarded(
		async () => ({
			checked: true,
			teams: await paginateRepo(octokit, repo, ep, toRepoTeamSummary),
		}),
		{ checked: false, teams: [] },
	);
}

/**
 * Raw self-hosted runner entry from the API response.
 */
type RawRunner = {
	id: number;
	name: string;
	labels?: { name: string; }[];
};

/**
 * Convert a raw runner entry into a {@link RunnerSummary}.
 *
 * @param raw - Raw API object to convert.
 * @returns   The converted entry.
 */
function toRunnerSummary(raw: RawRunner): RunnerSummary {
	return {
		id: raw.id,
		name: raw.name,
		labels: (raw.labels ?? []).map(labelName),
	};
}

/**
 * Extract the name from a runner label object.
 *
 * @param label      - Runner label object.
 * @param label.name - Display text of the label.
 * @returns          The plain string form.
 */
function labelName(label: { name: string; }): string {
	return label.name;
}

/**
 * Raw webhook entry from the API response.
 */
type RawWebhook = {
	id: number;
	config?: {
		url?: string;
		insecure_ssl?: string | number;
	};
};

/**
 * Convert a raw webhook entry into a {@link WebhookSummary}.
 *
 * @param raw - Raw API object to convert.
 * @returns   The converted entry.
 */
function toWebhookSummary(raw: RawWebhook): WebhookSummary {
	const cfg = raw.config ?? {};

	return {
		id: raw.id,
		url: cfg.url ?? '',
		insecureSsl: parseInsecureSsl(cfg.insecure_ssl),
	};
}

/**
 * Interpret the webhook `insecure_ssl` flag, returned as `"0"`/`"1"`.
 *
 * @param value - Value to normalise.
 * @returns     True when SSL verification is disabled.
 */
function parseInsecureSsl(value: string | number | undefined): boolean {
	if (typeof value === 'string') {
		return value === '1' || value.toLowerCase() === 'true';
	}

	return value === 1;
}

/**
 * Raw deploy key entry from the API response.
 */
type RawDeployKey = {
	id: number;
	title: string;
	read_only?: boolean;
};

/**
 * Convert a raw deploy key entry into a {@link DeployKeySummary}.
 *
 * @param raw - Raw API object to convert.
 * @returns   The converted entry.
 */
function toDeployKeySummary(raw: RawDeployKey): DeployKeySummary {
	return {
		id: raw.id,
		title: raw.title,
		readOnly: raw.read_only === true,
	};
}

/** Raw team entry from the API response. */
type RawRepoTeam = {
	slug: string;
	name: string;
	permission?: string;
};

/**
 * Convert a raw team entry into a {@link RepoTeamSummary}.
 *
 * @param raw - Raw API object to convert.
 * @returns   The converted entry.
 */
function toRepoTeamSummary(raw: RawRepoTeam): RepoTeamSummary {
	return {
		slug: raw.slug,
		name: raw.name,
		permission: raw.permission ?? 'pull',
	};
}

/**
 * Raw ruleset entry from the API response.
 */
type RawRuleset = {
	id: number;
	name: string;
	enforcement: string;
	target?: string;
};

/**
 * Convert a raw ruleset entry into a {@link RepoRulesetSummary}.
 *
 * @param raw - Raw API object to convert.
 * @returns   The converted entry.
 */
function toRulesetSummary(raw: RawRuleset): RepoRulesetSummary {
	return {
		id: raw.id,
		name: raw.name,
		enforcement: raw.enforcement,
		target: raw.target ?? 'branch',
	};
}

/**
 * Raw custom property value from the API response.
 */
type RawPropertyValue = {
	property_name: string;
	value: string | string[] | null;
};

/**
 * Convert a raw property value into a {@link CustomPropertyValue}.
 *
 * @param raw - Raw API object to convert.
 * @returns   The converted entry.
 */
function toPropertyValue(raw: RawPropertyValue): CustomPropertyValue {
	return {
		propertyName: raw.property_name,
		value: raw.value,
	};
}

/**
 * Raw custom property definition from the API response.
 */
type RawPropertyDefinition = {
	property_name: string;
	required?: boolean | null;
};

/**
 * Convert a raw definition into a {@link CustomPropertyDefinition}.
 *
 * @param raw - Raw API object to convert.
 * @returns   The converted entry.
 */
function toPropertyDefinition(raw: RawPropertyDefinition): CustomPropertyDefinition {
	return {
		propertyName: raw.property_name,
		required: raw.required === true,
	};
}

/**
 * Raw collaborator entry from the API response.
 */
type RawCollaborator = {
	login: string;
	role_name?: string;
	permissions?: {
		admin?: boolean;
		maintain?: boolean;
		push?: boolean;
		triage?: boolean;
		pull?: boolean;
	};
};

/**
 * Convert a raw collaborator entry into a {@link Collaborator}.
 *
 * @param raw - Raw API object to convert.
 * @returns   The converted entry.
 */
function toCollaborator(raw: RawCollaborator): Collaborator {
	return {
		login: raw.login,
		permission: derivePermission(raw),
	};
}

/**
 * Derive the effective permission level from a raw collaborator entry.
 *
 * @param raw - Raw API object to convert.
 * @returns   The effective permission level.
 */
function derivePermission(raw: RawCollaborator): CollaboratorPermission {
	const role = raw.role_name?.toLowerCase();

	if (role === 'admin' || role === 'maintain' || role === 'triage' || role === 'read') {
		return role;
	}

	if (role === 'write') {
		return 'write';
	}

	const perms = raw.permissions ?? {};

	if (perms.admin) {
		return 'admin';
	}
	if (perms.maintain) {
		return 'maintain';
	}
	if (perms.push) {
		return 'write';
	}
	if (perms.triage) {
		return 'triage';
	}

	return 'read';
}

/**
 * Raw environment protection rule from the API response.
 */
type RawProtectionRule = {
	type: string;
	reviewers?: unknown;
	wait_timer?: number;
};

/**
 * Raw deployment environment entry from the API response.
 */
type RawEnvironment = {
	name: string;
	protection_rules?: RawProtectionRule[];
	deployment_branch_policy?: unknown;
};

/**
 * Convert a raw environment entry into an {@link EnvironmentSummary}.
 *
 * @param raw - Raw API object to convert.
 * @returns   The converted entry.
 */
function toEnvironmentSummary(raw: RawEnvironment): EnvironmentSummary {
	const rules = raw.protection_rules ?? [];

	return {
		name: raw.name,
		hasReviewers: rules.some(isReviewerRule),
		hasWaitTimer: rules.some(isWaitTimerRule),
		hasBranchPolicy: raw.deployment_branch_policy !== null &&
			raw.deployment_branch_policy !== undefined,
	};
}

/**
 * Check whether a protection rule requires reviewers.
 *
 * @param rule      - Protection rule returned by the API.
 * @param rule.type - Rule type identifier.
 * @returns         True for reviewer rules.
 */
function isReviewerRule(rule: { type: string; }): boolean {
	return rule.type === 'required_reviewers';
}

/**
 * Check whether a protection rule sets a positive wait timer.
 *
 * @param rule            - Protection rule returned by the API.
 * @param rule.type       - Rule type identifier.
 * @param rule.wait_timer - Configured wait timer in minutes.
 * @returns               True for positive wait timers.
 */
function isWaitTimerRule(rule: { type: string; wait_timer?: number; }): boolean {
	return rule.type === 'wait_timer' && (rule.wait_timer ?? 0) > 0;
}

/*
 * ---------------------------------------------------------------------------
 * Internal helpers — error-guarded fetch and pagination
 * ---------------------------------------------------------------------------
 */

/** Options for {@link guarded}. */
type GuardOptions = {
	/** When `true`, only 404 is caught (403 is re-thrown). */
	catch404Only?: boolean;

	/** When `true`, 409 is also caught alongside 404 and 403. */
	catch409?: boolean;
};

/**
 * Run an async function and return its result, or a static fallback when the
 * call fails with a swallowable HTTP status (404, and by default also
 * non-rate-limited 403). Rate-limit errors always propagate.
 *
 * @param    fn       - Async operation to execute.
 * @param    fallback - Value returned on a caught error.
 * @param    options  - Adjust which statuses are caught.
 * @returns           The result or the fallback.
 * @template T        Result type of the async operation.
 */
async function guarded<T>(
	fn: () => Promise<T>,
	/* eslint-disable-next-line @typescript-eslint/no-explicit-any --
	   The fallback must be structurally compatible with T but TypeScript
	   infers literal types from fn that are too narrow for the error case
	   (e.g. checked:true vs checked:false). Widening via mapped types is
	   fragile so we accept `any` and cast on the way out. */
	fallback: any,
	options?: GuardOptions,
): Promise<T> {
	try {
		return await fn();
	} catch (err: unknown) {
		if (isHttpStatus(err, 404)) return fallback as T;
		if (!options?.catch404Only && isForbiddenNotRateLimited(err)) return fallback as T;
		if (options?.catch409 && isHttpStatus(err, 409)) return fallback as T;
		throw err;
	}
}

/**
 * Paginate a repo-scoped endpoint and map each item.
 *
 * @param    octokit  - Authenticated Octokit client.
 * @param    repo     - Target repository.
 * @param    endpoint - Paginating endpoint from `octokit.rest.*`.
 * @param    map      - Per-item mapper applied to each raw API object.
 * @returns           The mapped result array.
 * @template TRaw     Raw item type returned by the API.
 * @template TResult  Mapped item type after transformation.
 */
async function paginateRepo<TRaw, TResult>(
	octokit: Octokit,
	repo: RepoRef,
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	endpoint: any,
	map: (raw: TRaw) => TResult,
): Promise<TResult[]> {
	const data: unknown[] = await octokit.paginate(endpoint, {
		owner: repo.owner,
		repo: repo.name,
		per_page: 100,
	});

	return (data as TRaw[]).map(map);
}

/**
 * Paginate an org-scoped endpoint and map each item.
 *
 * @param    octokit  - Authenticated Octokit client.
 * @param    org      - Organisation login.
 * @param    endpoint - Paginating endpoint from `octokit.rest.*`.
 * @param    map      - Per-item mapper applied to each raw API object.
 * @returns           The mapped result array.
 * @template TRaw     Raw item type returned by the API.
 * @template TResult  Mapped item type after transformation.
 */
async function paginateOrg<TRaw, TResult>(
	octokit: Octokit,
	org: string,
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	endpoint: any,
	map: (raw: TRaw) => TResult,
): Promise<TResult[]> {
	const data: unknown[] = await octokit.paginate(endpoint, {
		org,
		per_page: 100,
	});

	return (data as TRaw[]).map(map);
}

/**
 * Error shape carrying an HTTP status code.
 */
type WithStatus = {
	status: unknown;
};

/**
 * Check whether an error carries the given HTTP status.
 *
 * @param err    - Error thrown by an Octokit request.
 * @param status - HTTP status to test for.
 * @returns      True when the status matches.
 */
function isHttpStatus(err: unknown, status: number): boolean {
	return typeof err === 'object' &&
		err !== null &&
		'status' in err &&
		(err as WithStatus).status === status;
}

/** Error shape carrying response headers. */
type ErrorResponse = {
	response?: {
		headers?: Record<string, string | undefined>;
	};
	message?: unknown;
};

/**
 * A 403 can mean two very different things: the token lacks permission (a
 * benign "not configured" we swallow), or we have been rate-limited (which we
 * must NOT swallow — that would silently turn a throttled request into a clean
 * pass and hide a finding). Distinguish them by the rate-limit signals GitHub
 * attaches to the response.
 *
 * @internal
 * @param err - Error thrown by an Octokit request.
 * @returns   Whether the error is a rate limit.
 */
export function isRateLimited(err: unknown): boolean {
	if (isHttpStatus(err, 429)) {
		return true;
	}
	if (!isHttpStatus(err, 403)) {
		return false;
	}

	const headers = (err as ErrorResponse).response?.headers ?? {};
	const remaining = headers['x-ratelimit-remaining'];

	if (remaining === '0' || headers['retry-after'] !== undefined) {
		return true;
	}

	const message = (err as ErrorResponse).message;

	if (typeof message !== 'string') {
		return false;
	}

	const lower = message.toLowerCase();

	return lower.includes('rate limit') ||
		lower.includes('secondary rate') ||
		lower.includes('abuse');
}

/**
 * True only for a genuine permission-denied 403 — a rate-limit 403 returns
 * false here so it propagates as a visible error instead of a silent skip.
 *
 * @param err - Error thrown by an Octokit request.
 * @returns   Whether the error is a benign permission failure.
 */
function isForbiddenNotRateLimited(err: unknown): boolean {
	return isHttpStatus(err, 403) && !isRateLimited(err);
}
