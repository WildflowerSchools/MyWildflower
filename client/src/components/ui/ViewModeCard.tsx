import { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useViewModeClasses, useConditionalStyles } from "@/hooks/useViewMode";
import { cn } from "@/lib/utils";

interface ViewModeCardProps {
  title?: string;
  children: ReactNode;
  className?: string;
  headerActions?: ReactNode;
  variant?: "default" | "elevated" | "minimal";
}

export function ViewModeCard({ 
  title, 
  children, 
  className, 
  headerActions, 
  variant = "default" 
}: ViewModeCardProps) {
  const { cardClass, isMobile } = useViewModeClasses();
  const { spacing, padding } = useConditionalStyles();
  
  const cardVariants = {
    default: cardClass,
    elevated: cardClass + " shadow-lg",
    minimal: "bg-transparent border-0 shadow-none"
  };
  
  return (
    <Card className={cn(cardVariants[variant], className)}>
      {title && (
        <CardHeader className={cn(
          "flex flex-row items-center justify-between space-y-0",
          isMobile ? padding.sm : padding.md
        )}>
          <CardTitle className={cn(
            "wf-text-primary font-semibold",
            isMobile ? "text-lg" : "text-xl"
          )}>
            {title}
          </CardTitle>
          {headerActions && (
            <div className="flex items-center space-x-2">
              {headerActions}
            </div>
          )}
        </CardHeader>
      )}
      <CardContent className={cn(
        isMobile ? padding.sm : padding.md,
        !title && "pt-6"
      )}>
        {children}
      </CardContent>
    </Card>
  );
}

// Status badge component that's viewmode aware
interface ViewModeStatusBadgeProps {
  status: "enrolled" | "prospective" | "graduated" | "withdrawn";
  children: ReactNode;
  className?: string;
}

export function ViewModeStatusBadge({ status, children, className }: ViewModeStatusBadgeProps) {
  const { 
    statusEnrolled, 
    statusProspective, 
    statusGraduated, 
    statusWithdrawn,
    isMobile 
  } = useViewModeClasses();
  
  const statusClasses = {
    enrolled: statusEnrolled,
    prospective: statusProspective,
    graduated: statusGraduated,
    withdrawn: statusWithdrawn
  };
  
  return (
    <span className={cn(
      statusClasses[status],
      "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
      isMobile && "px-3 py-1 text-sm",
      className
    )}>
      {children}
    </span>
  );
}

// Button component that's viewmode aware
interface ViewModeButtonProps {
  variant?: "primary" | "secondary";
  size?: "sm" | "md" | "lg";
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  disabled?: boolean;
}

export function ViewModeButton({ 
  variant = "primary", 
  size = "md", 
  children, 
  className, 
  onClick, 
  disabled 
}: ViewModeButtonProps) {
  const { buttonPrimary, buttonSecondary, isMobile } = useViewModeClasses();
  
  const variantClasses = {
    primary: buttonPrimary,
    secondary: buttonSecondary
  };
  
  const sizeClasses = {
    sm: isMobile ? "px-3 py-1.5 text-sm" : "px-2 py-1 text-xs",
    md: isMobile ? "px-6 py-3 text-base" : "px-4 py-2 text-sm",
    lg: isMobile ? "px-8 py-4 text-lg" : "px-6 py-3 text-base"
  };
  
  return (
    <button
      className={cn(
        variantClasses[variant],
        sizeClasses[size],
        disabled && "opacity-50 cursor-not-allowed",
        className
      )}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

// Input component that's viewmode aware
interface ViewModeInputProps {
  placeholder?: string;
  value?: string;
  onChange?: (value: string) => void;
  className?: string;
  disabled?: boolean;
}

export function ViewModeInput({ 
  placeholder, 
  value, 
  onChange, 
  className, 
  disabled 
}: ViewModeInputProps) {
  const { inputClass } = useViewModeClasses();
  
  return (
    <input
      type="text"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange?.(e.target.value)}
      disabled={disabled}
      className={cn(inputClass, className)}
    />
  );
}