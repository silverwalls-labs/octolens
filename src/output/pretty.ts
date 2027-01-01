import { styleText } from 'node:util';
import { compareSeverity } from '../types/severity.ts';
import type {
	Finding, OrgScanReport, RuleRun, ScanResult, Severity,
} from '../types/index.ts';
import { subjectLabel } from './subject.ts';

/** Accepted style format values for {@link styleText}. */
type StyleFormat = Parameters<typeof styleText>[0];

/** A function that conditionally applies ANSI styling to text. */
type StyleFn = (format: StyleFormat, text: string) => string;

/** Map severity levels to their ANSI style descriptors. */
const SEVERITY_STYLE: Record<Severity, StyleFormat> = {
	critical: [ 'bold', 'red' ],
	high: 'red',
	medium: 'yellow',
	low: 'cyan',
	info: 'gray',
};

const ANSI_RE = /\x1b\[[0-9;]*m/g;

/**
 * Build a style function that either applies ANSI formatting or strips
 * any pre-existing ANSI sequences.
 *
 * @param useColor - Whether ANSI escape sequences should be emitted.
 * @returns        A function that applies (or strips) styling.
 */
function createStyleFn(useColor: boolean): StyleFn {
	if (!useColor) {
		return (_format, text) => text.replace(ANSI_RE, '');
	}

	return (format, text) => styleText(format, text, { validateStream: false });
}

/**
 * Whether color should be enabled by default: stdout must be a TTY
 * attached to a terminal that can render ANSI (`TERM=dumb` cannot),
 * and `NO_COLOR` must be unset. An explicit `color` option always
 * wins over this detection.
 *
 * @returns True when ANSI colors should be emitted by default.
 */
function colorEnabledByDefault(): boolean {
	return !process.env.NO_COLOR &&
		process.env.TERM !== 'dumb' &&
		(process.stdout.isTTY ?? false);
}

/** Options for {@link formatPretty}. */
export type PrettyOptions = {
	/** Enable ANSI colors. Defaults to TTY detection on stdout. */
	color?: boolean;
};

/**
 * Format a scan result as a human-readable, optionally colorized string.
 *
 * Findings are sorted most-severe-first. The output includes a header,
 * individual findings with severity tags, and a summary section with
 * rule coverage and per-severity counts.
 *
 * @param result  - The scan result to format.
 * @param options - Formatting options.
 * @returns       The formatted text.
 */
export function formatPretty(result: ScanResult, options: PrettyOptions = {}): string {
	const useColor = options.color ?? colorEnabledByDefault();
	const style = createStyleFn(useColor);

	const lines: string[] = [];

	const targetLabel = result.target.type === 'repo' ?
		`${result.target.owner}/${result.target.name}` :
		result.target.org;

	lines.push(style('bold', `Octolens scan — ${targetLabel}`));
	lines.push('');

	if (result.findings.length === 0) {
		lines.push(style('green', '  No findings at or above severity threshold.'));
	} else {
		const sorted = [ ...result.findings ].sort(bySeverityDesc);

		for (const finding of sorted) {
			lines.push(formatFinding(finding, style));
			lines.push('');
		}
	}

	const counts = result.summary.findingsBySeverity;
	const summaryParts = (Object.keys(counts) as Severity[])
		.filter((s) => counts[s] > 0)
		.map((s) => `${style(SEVERITY_STYLE[s], s)}: ${counts[s]}`);

	lines.push(style('bold', 'Summary'));
	if (result.runs.length > 0) {
		lines.push(`  ${formatCoverage(result.runs, style)}`);
	}
	lines.push(`  Findings (>= ${result.threshold}): ${result.summary.findingsTotal}`);
	if (summaryParts.length > 0) {
		lines.push(`  ${summaryParts.join('  ')}`);
	}

	return `${lines.join('\n')}\n`;
}

/**
 * Format an organisation fleet report as a human-readable string.
 *
 * Shows the org-posture findings, a section per repository that has
 * findings (clean repositories are collapsed into a single count), failed
 * and skipped repositories, and an aggregate summary.
 *
 * @param report  - The fleet scan report to format.
 * @param options - Formatting options.
 * @returns       The formatted text.
 */
export function formatPrettyReport(report: OrgScanReport, options: PrettyOptions = {}): string {
	const useColor = options.color ?? colorEnabledByDefault();
	const style = createStyleFn(useColor);

	const lines: string[] = [];
	const header = `Octolens scan — ${report.target.org} ` +
		`(organization + ${report.summary.reposScanned} repositories)`;

	lines.push(style('bold', header));
	lines.push('');

	lines.push(style('bold', 'Organization posture'));
	pushFindings(lines, report.org.findings, style);
	lines.push('');

	const flagged = report.repos.filter((r) => r.findings.length > 0);
	const cleanCount = report.repos.length - flagged.length;

	lines.push(style('bold', `Repositories (${report.summary.reposScanned} scanned)`));
	for (const repo of flagged) {
		for (const finding of [ ...repo.findings ].sort(bySeverityDesc)) {
			lines.push(formatFinding(finding, style));
			lines.push('');
		}
	}
	if (cleanCount > 0) {
		lines.push(style('green', `  ${cleanCount} repositories with no findings.`));
	}
	if (report.repos.length === 0) {
		lines.push('  No repositories scanned.');
	}
	lines.push('');

	if (report.failures.length > 0) {
		lines.push(style('bold', `Failed repositories (${report.failures.length})`));
		for (const failure of report.failures) {
			const label = `${failure.repo.owner}/${failure.repo.name}`;

			lines.push(style('yellow', `  ${label}: ${failure.error}`));
		}
		lines.push('');
	}

	if (report.skipped.length > 0) {
		lines.push(style('gray', `  Skipped: ${formatSkipCounts(report.skipped)}`));
		lines.push('');
	}

	const counts = report.summary.findingsBySeverity;
	const summaryParts = (Object.keys(counts) as Severity[])
		.filter((s) => counts[s] > 0)
		.map((s) => `${style(SEVERITY_STYLE[s], s)}: ${counts[s]}`);
	const allRuns = [ report.org, ...report.repos ].flatMap((r) => r.runs);

	lines.push(style('bold', 'Summary'));
	lines.push(`  Repositories: ${report.summary.reposScanned} scanned · ` +
		`${report.summary.reposSkipped} skipped · ${report.summary.reposFailed} failed`);
	if (!report.summary.listingComplete) {
		const warning = '  Repository listing incomplete — some repositories may be missing.';

		lines.push(style('yellow', warning));
	}
	if (allRuns.length > 0) {
		lines.push(`  ${formatCoverage(allRuns, style)}`);
	}
	lines.push(`  Findings (>= ${report.threshold}): ${report.summary.findingsTotal}`);
	if (summaryParts.length > 0) {
		lines.push(`  ${summaryParts.join('  ')}`);
	}

	return `${lines.join('\n')}\n`;
}

/**
 * Append rendered findings (sorted by severity) to the output lines.
 *
 * @param lines    - Output line accumulator (mutated in place).
 * @param findings - Findings to render.
 * @param style    - Applies ANSI styling when color is enabled.
 */
function pushFindings(lines: string[], findings: Finding[], style: StyleFn): void {
	if (findings.length === 0) {
		lines.push(style('green', '  No findings at or above severity threshold.'));

		return;
	}

	for (const finding of [ ...findings ].sort(bySeverityDesc)) {
		lines.push(formatFinding(finding, style));
		lines.push('');
	}
}

/**
 * Summarise skip entries into per-reason counts.
 *
 * @param skipped - Skip entries from the fleet report.
 * @returns       The per-reason counts joined into one label.
 */
function formatSkipCounts(skipped: OrgScanReport['skipped']): string {
	const byReason = new Map<string, number>();

	for (const skip of skipped) {
		byReason.set(skip.reason, (byReason.get(skip.reason) ?? 0) + 1);
	}

	return [ ...byReason.entries() ]
		.map(([ reason, count ]) => `${count} ${reason}`)
		.join(' · ');
}

/**
 * Format the passed/flagged/skipped/errored counters for the summary line.
 *
 * @param runs  - Rule runs to aggregate.
 * @param style - Applies ANSI styling when color is enabled.
 * @returns     The formatted counter line.
 */
function formatCoverage(runs: RuleRun[], style: StyleFn): string {
	const passed = runs.filter(isPass).length;
	const flagged = runs.filter(isFlagged).length;
	const skipped = runs.filter((run) => run.status === 'skipped').length;
	const errored = runs.filter((run) => run.status === 'error').length;

	const erroredText = `${errored} errored`;
	const parts = [
		`${passed} passed`,
		`${flagged} flagged`,
		`${skipped} skipped`,
		errored > 0 ?
			style('yellow', erroredText) :
			erroredText,
	];

	return parts.join(' · ');
}

/**
 * Check whether a rule run completed with no findings.
 *
 * @param run - Rule run to inspect.
 * @returns   True for a clean pass.
 */
function isPass(run: RuleRun): boolean {
	return run.status === 'ok' && run.findings.length === 0;
}

/**
 * Check whether a rule run completed with findings.
 *
 * @param run - Rule run to inspect.
 * @returns   True when findings were produced.
 */
function isFlagged(run: RuleRun): boolean {
	return run.status === 'ok' && run.findings.length > 0;
}

/**
 * Comparator ordering findings from highest to lowest severity.
 *
 * @param a - First item to compare.
 * @param b - Second item to compare.
 * @returns Negative, zero, or positive per comparator contract.
 */
function bySeverityDesc(a: Finding, b: Finding): number {
	return compareSeverity(a.severity, b.severity);
}

/**
 * Render a single finding with severity colouring and metadata lines.
 *
 * @param finding - Finding to render.
 * @param style   - Applies ANSI styling when color is enabled.
 * @returns       The rendered finding block.
 */
function formatFinding(finding: Finding, style: StyleFn): string {
	const tag = style(SEVERITY_STYLE[finding.severity], `[${finding.severity.toUpperCase()}]`);
	const head = `${tag} ${style('bold', finding.title)}`;
	const meta = style('gray', `  ${finding.ruleId} - ${subjectLabel(finding)}`);

	const out = [ head, meta ];

	if (finding.detail) {
		out.push(`  ${finding.detail}`);
	}
	if (finding.remediation) {
		out.push(style('gray', `  Remediation: ${finding.remediation}`));
	}
	if (finding.references && finding.references.length > 0) {
		for (const ref of finding.references) {
			out.push(style('gray', `    -> ${ref.name}: ${ref.url}`));
		}
	}

	return out.join('\n');
}
