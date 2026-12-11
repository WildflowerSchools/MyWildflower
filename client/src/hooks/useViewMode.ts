import { useState, useEffect } from 'react';

export type ViewMode = 'mobile' | 'desktop';

export function useViewMode(): ViewMode {
  const [viewMode, setViewMode] = useState<ViewMode>('desktop');

  useEffect(() => {
    const checkViewMode = () => {
      // Use 1024px as the breakpoint to match our CSS media queries
      const isMobile = window.innerWidth < 1024;
      setViewMode(isMobile ? 'mobile' : 'desktop');
    };

    // Check immediately
    checkViewMode();

    // Listen for window resize
    window.addEventListener('resize', checkViewMode);

    return () => {
      window.removeEventListener('resize', checkViewMode);
    };
  }, []);

  return viewMode;
}

// Hook to get viewmode-aware classes
export function useViewModeClasses() {
  const viewMode = useViewMode();
  
  return {
    viewMode,
    isMobile: viewMode === 'mobile',
    isDesktop: viewMode === 'desktop',
    
    // Common class helpers
    cardClass: viewMode === 'mobile' 
      ? 'wf-card bg-card/95 backdrop-blur-sm' 
      : 'wf-card hover:shadow-md transition-shadow',
    
    buttonPrimary: viewMode === 'mobile'
      ? 'wf-button-primary px-6 py-3 text-base'
      : 'wf-button-primary px-4 py-2 text-sm',
    
    buttonSecondary: viewMode === 'mobile'
      ? 'wf-button-secondary px-6 py-3 text-base'
      : 'wf-button-secondary px-4 py-2 text-sm',
    
    inputClass: viewMode === 'mobile'
      ? 'wf-input text-base py-3'
      : 'wf-input text-sm py-2',
    
    textPrimary: 'wf-text-primary',
    textSecondary: 'wf-text-secondary',
    
    // Navigation classes
    navLink: viewMode === 'mobile'
      ? 'wf-nav-link py-4 px-6 text-base'
      : 'wf-nav-link py-2 px-3 text-sm',
    
    navLinkActive: 'wf-nav-link-active',
    
    // Layout classes
    pageContainer: 'wf-page-container',
    contentArea: viewMode === 'mobile'
      ? 'wf-content-area px-4 py-6'
      : 'wf-content-area px-6 py-8',
    
    // Grid classes
    gridCols: viewMode === 'mobile'
      ? 'grid grid-cols-1 gap-4'
      : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6',
    
    // Status badge classes
    statusEnrolled: 'wf-status-enrolled',
    statusProspective: 'wf-status-prospective',
    statusGraduated: 'wf-status-graduated',
    statusWithdrawn: 'wf-status-withdrawn',
    
    // Form classes
    formLabel: 'wf-form-label',
    formError: 'wf-form-error',
    formHelp: 'wf-form-help',
  };
}

// Hook for conditional styling based on view mode
export function useConditionalStyles() {
  const viewMode = useViewMode();
  
  return {
    viewMode,
    
    // Conditional style functions
    conditionalClass: (mobileClass: string, desktopClass: string) =>
      viewMode === 'mobile' ? mobileClass : desktopClass,
    
    // Spacing helpers
    spacing: {
      xs: viewMode === 'mobile' ? 'space-y-3' : 'space-y-2',
      sm: viewMode === 'mobile' ? 'space-y-4' : 'space-y-3',
      md: viewMode === 'mobile' ? 'space-y-6' : 'space-y-4',
      lg: viewMode === 'mobile' ? 'space-y-8' : 'space-y-6',
    },
    
    // Padding helpers
    padding: {
      xs: viewMode === 'mobile' ? 'p-3' : 'p-2',
      sm: viewMode === 'mobile' ? 'p-4' : 'p-3',
      md: viewMode === 'mobile' ? 'p-6' : 'p-4',
      lg: viewMode === 'mobile' ? 'p-8' : 'p-6',
    },
    
    // Text size helpers
    text: {
      xs: viewMode === 'mobile' ? 'text-sm' : 'text-xs',
      sm: viewMode === 'mobile' ? 'text-base' : 'text-sm',
      md: viewMode === 'mobile' ? 'text-lg' : 'text-base',
      lg: viewMode === 'mobile' ? 'text-xl' : 'text-lg',
      xl: viewMode === 'mobile' ? 'text-2xl' : 'text-xl',
    },
  };
}