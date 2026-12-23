import { hosted } from '@/lib/hosted';
import { lazy, Suspense } from 'react';
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Route, Router, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { SettingsProvider } from "./contexts/SettingsContext";
import { ProviderProvider } from "./contexts/ProviderContext";
import { ToolProvider } from "./contexts/ToolContext";
import { ConversationProvider } from "./contexts/ConversationContext";
import { JobProvider } from "./contexts/JobContext";
import { ArtifactProvider } from "./contexts/ArtifactContext";
import { OfflineQueueProvider } from "./contexts/OfflineQueueContext";
import { PromptChainProvider } from "./contexts/PromptChainContext";
import AppShell from "./components/AppShell";

// Lazy-loaded pages
const ConversePage = lazy(() => import("./pages/ConversePage"));
const DescribePage = lazy(() => import("./pages/DescribePage"));
const CreatePage = lazy(() => import("./pages/CreatePage"));
const EvaluatePage = lazy(() => import("./pages/EvaluatePage"));
const GalleryPage = lazy(() => import("./pages/GalleryPage"));
const VoicePage = lazy(() => import("./pages/VoicePage"));
const FavoritesPage = lazy(() => import("./pages/FavoritesPage"));
const CollectionsPage = lazy(() => import("./pages/CollectionsPage"));
const TemplatesPage = lazy(() => import("./pages/TemplatesPage"));
const PresetsPage = lazy(() => import("./pages/PresetsPage"));
const ModelsPage = lazy(() => import("./pages/ModelsPage"));
const AnalyticsPage = lazy(() => import("./pages/AnalyticsPage"));
const TokenizerPage = lazy(() => import("./pages/TokenizerPage"));
const BatchesPage = lazy(() => import("./pages/BatchesPage"));
const ResearchToolsPage = lazy(() => import("./pages/ResearchToolsPage"));
const ShowcasePage = lazy(() => import("./pages/ShowcasePage"));
const SharePage = lazy(() => import("./pages/SharePage"));
// Stage 4 universal merge — surfaces ported from ux-llm-media
const ImageGenPage = lazy(() => import("./pages/ImageGenPage"));
const ImageEditPage = lazy(() => import("./pages/ImageEditPage"));
const VideoEditPage = lazy(() => import("./pages/VideoEditPage"));
const RewriteHistoryPage = lazy(() => import("./pages/RewriteHistoryPage"));
const ApiKeyPage = lazy(() => import("./pages/ApiKeyPage"));
const ComparisonPage = lazy(() => import("./pages/ComparisonPage"));
const NotFound = lazy(() => import("./pages/NotFound"));

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "") || "";

function PageFallback() {
  return (
    <div className="flex-1 flex items-center justify-center">
      <div className="w-6 h-6 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
    </div>
  );
}

function AppRouter() {
  return (
    <Router base={BASE}>
      <AppShell>
        <Suspense fallback={<PageFallback />}>
          <Switch>
            <Route path="/" component={ConversePage} />
            {hosted && <Route path="/describe" component={DescribePage} />}
            <Route path="/create" component={CreatePage} />
            <Route path="/research" component={ResearchToolsPage} />
            <Route path="/research/tools" component={ResearchToolsPage} />
            <Route path="/evaluate" component={EvaluatePage} />
            <Route path="/voice" component={VoicePage} />
            <Route path="/favorites" component={FavoritesPage} />
            <Route path="/templates" component={TemplatesPage} />
            <Route path="/presets" component={PresetsPage} />
            <Route path="/models" component={ModelsPage} />
            <Route path="/analytics" component={AnalyticsPage} />
            <Route path="/tokenizer" component={TokenizerPage} />
            <Route path="/batches" component={BatchesPage} />
            <Route path="/showcase" component={ShowcasePage} />
            <Route path="/share/:token" component={SharePage} />
            <Route path="/gallery/collections" component={CollectionsPage} />
            <Route path="/gallery" component={GalleryPage} />
            {/* Stage 4 universal merge — media generation/editing surfaces */}
            <Route path="/images/edit" component={ImageEditPage} />
            <Route path="/images" component={ImageGenPage} />
            <Route path="/videos/edit" component={VideoEditPage} />
            <Route path="/rewrites" component={RewriteHistoryPage} />
            <Route path="/api-key" component={ApiKeyPage} />
            <Route path="/compare" component={ComparisonPage} />
            <Route component={NotFound} />
          </Switch>
        </Suspense>
      </AppShell>
    </Router>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <SettingsProvider>
          <ProviderProvider>
            <TooltipProvider>
              <ToolProvider>
                <ConversationProvider>
                  <JobProvider>
                    <ArtifactProvider>
                      <OfflineQueueProvider>
                        <PromptChainProvider>
                          <Toaster />
                          <AppRouter />
                        </PromptChainProvider>
                      </OfflineQueueProvider>
                    </ArtifactProvider>
                  </JobProvider>
                </ConversationProvider>
              </ToolProvider>
            </TooltipProvider>
          </ProviderProvider>
        </SettingsProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
