import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';
import { getSupabaseServerConfig } from './api/_configHelper.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig(({ command }) => {
  let resolvedServerConfig: { url: string; anonKey: string } | null = null;
  try {
    resolvedServerConfig = getSupabaseServerConfig(process.env);
  } catch {
    resolvedServerConfig = null;
  }

  // Enforce required build variables when deploying on Vercel
  if (process.env.VERCEL) {
    const url = resolvedServerConfig?.url || process.env.VITE_SUPABASE_URL || '';
    const anonKey = resolvedServerConfig?.anonKey || process.env.VITE_SUPABASE_ANON_KEY || '';

    const isInvalidUrl = !url ||
      url.includes('YOUR_') ||
      url.includes('your-project-ref') ||
      !url.startsWith('https://');

    const isInvalidKey = !anonKey ||
      anonKey.includes('YOUR_') ||
      anonKey.length < 20;

    if (isInvalidUrl || isInvalidKey) {
      throw new Error(
        `\n[Vercel Build Error] Missing or invalid Supabase build environment variables.\n` +
        `Both VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be provided in Vercel project settings.\n` +
        `Received: VITE_SUPABASE_URL=${url ? '[PROVIDED]' : '[EMPTY]'}, VITE_SUPABASE_ANON_KEY=${anonKey ? '[PROVIDED]' : '[EMPTY]'}\n`
      );
    }
  }

  // Exclude the demo database module from the production bundle
  const aliases: Array<{ find: string | RegExp; replacement: string }> = [
    ...(command === 'build'
      ? [{ find: /^.*\/demoDb\.js$/, replacement: path.resolve(__dirname, 'js/demoDbStub.js') }]
      : []),
    { find: '@', replacement: path.resolve(__dirname, '.') },
  ];

  const rawSupabaseUrl = (
    resolvedServerConfig?.url ||
    process.env.VITE_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ''
  ).trim();
  let supabaseOrigin = '';
  try {
    if (
      rawSupabaseUrl.startsWith('https://') &&
      !rawSupabaseUrl.includes('YOUR_') &&
      !rawSupabaseUrl.includes('your-project-ref')
    ) {
      supabaseOrigin = new URL(rawSupabaseUrl).origin;
    }
  } catch {
    supabaseOrigin = '';
  }

  return {
    define: {
      // Anonymous visit counts (js/usage.js) are sent only when PostHog is set up.
      'import.meta.env.VITE_USAGE_COUNTS': JSON.stringify(process.env.POSTHOG_PROJECT_TOKEN && process.env.POSTHOG_HOST ? '1' : ''),
      ...(resolvedServerConfig
        ? {
            'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(resolvedServerConfig.url),
            'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(resolvedServerConfig.anonKey),
          }
        : {}),
    },
    plugins: [
      {
        name: 'trendz-supabase-preconnect',
        transformIndexHtml(html) {
          if (!supabaseOrigin) return html;
          if (html.includes(`rel="preconnect" href="${supabaseOrigin}"`)) return html;
          const tag = `    <link rel="preconnect" href="${supabaseOrigin}" crossorigin />\n`;
          if (html.includes('</head>')) {
            return html.replace('</head>', `${tag}  </head>`);
          }
          return html;
        },
      },
    ],
    resolve: {
      alias: aliases,
    },
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          landing: path.resolve(__dirname, 'landing.html'),
          about: path.resolve(__dirname, 'about.html'),
          achievements: path.resolve(__dirname, 'achievements.html'),
          franchise: path.resolve(__dirname, 'franchise.html'),
          privacy: path.resolve(__dirname, 'privacy.html'),
          student: path.resolve(__dirname, 'pages/student.html'),
          progress: path.resolve(__dirname, 'pages/progress.html'),
          journey: path.resolve(__dirname, 'pages/journey.html'),
          roundScores: path.resolve(__dirname, 'pages/round-scores.html'),
          basics: path.resolve(__dirname, 'pages/basics.html'),
          basicsPractice: path.resolve(__dirname, 'pages/basics-practice.html'),
          practice: path.resolve(__dirname, 'pages/practice.html'),
          flash: path.resolve(__dirname, 'pages/flash.html'),
          elements: path.resolve(__dirname, 'pages/elements.html'),
          elementDrill: path.resolve(__dirname, 'pages/element-drill.html'),
          memoriad: path.resolve(__dirname, 'pages/memoriad.html'),
          memoriadPlay: path.resolve(__dirname, 'pages/memoriad-play.html'),
          oralRounds: path.resolve(__dirname, 'pages/oral-rounds.html'),
          simple: path.resolve(__dirname, 'pages/simple.html'),
          national: path.resolve(__dirname, 'pages/national.html'),
          rush: path.resolve(__dirname, 'pages/rush.html'),
          abacus: path.resolve(__dirname, 'pages/abacus.html'),
          skills: path.resolve(__dirname, 'pages/skills.html'),
          admin: path.resolve(__dirname, 'pages/admin.html'),
          students: path.resolve(__dirname, 'pages/students.html'),
          categories: path.resolve(__dirname, 'pages/categories.html'),
          rounds: path.resolve(__dirname, 'pages/rounds.html'),
          todos: path.resolve(__dirname, 'pages/todos.html'),
          resources: path.resolve(__dirname, 'pages/resources.html'),
          studentDetail: path.resolve(__dirname, 'pages/student-detail.html'),
          review: path.resolve(__dirname, 'pages/review.html'),
          fairPlay: path.resolve(__dirname, 'pages/fair-play.html'),
          attendance: path.resolve(__dirname, 'pages/attendance.html'),
          targets: path.resolve(__dirname, 'pages/targets.html'),
          weeklyTests: path.resolve(__dirname, 'pages/weekly-tests.html'),
          weeklyTest: path.resolve(__dirname, 'pages/weekly-test.html'),
          notifications: path.resolve(__dirname, 'pages/notifications.html'),
          account: path.resolve(__dirname, 'pages/account.html'),
          profile: path.resolve(__dirname, 'pages/profile.html'),
          arena: path.resolve(__dirname, 'pages/arena.html'),
          duels: path.resolve(__dirname, 'pages/duels.html'),
          'live-duel': path.resolve(__dirname, 'pages/live-duel.html'),
          store: path.resolve(__dirname, 'pages/store.html'),
          friends: path.resolve(__dirname, 'pages/friends.html'),
          community: path.resolve(__dirname, 'pages/community.html'),
          certificate: path.resolve(__dirname, 'pages/certificate.html'),
          announcements: path.resolve(__dirname, 'pages/announcements.html'),
          import: path.resolve(__dirname, 'pages/import.html'),
          homework: path.resolve(__dirname, 'pages/homework.html'),
          studentAccess: path.resolve(__dirname, 'pages/student-access.html'),
          leaderboard: path.resolve(__dirname, 'pages/leaderboard.html'),
          competition: path.resolve(__dirname, 'pages/competition.html'),
          monthlyReport: path.resolve(__dirname, 'pages/monthly-report.html'),
          report: path.resolve(__dirname, 'pages/report.html'),
          backup: path.resolve(__dirname, 'pages/backup.html'),
          settings: path.resolve(__dirname, 'pages/settings.html'),
          teacher: path.resolve(__dirname, 'pages/teacher.html'),
          teachers: path.resolve(__dirname, 'pages/teachers.html'),
          network: path.resolve(__dirname, 'pages/network.html'),
          featureSwitches: path.resolve(__dirname, 'pages/feature-switches.html'),
          fees: path.resolve(__dirname, 'pages/fees.html'),
          feeSettings: path.resolve(__dirname, 'pages/fee-settings.html'),
          feePayments: path.resolve(__dirname, 'pages/fee-payments.html'),
          centre: path.resolve(__dirname, 'pages/centre.html'),
          liveClasses: path.resolve(__dirname, 'pages/live-classes.html'),
          liveRoom: path.resolve(__dirname, 'pages/live-room.html'),
          myLiveClasses: path.resolve(__dirname, 'pages/my-live-classes.html'),
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
