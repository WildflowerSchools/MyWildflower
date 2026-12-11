import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

interface CrudOptions<T> {
  resourceName: string;
  endpoint: string;
  queryKey: string[];
  transformData?: (data: any) => T;
  onSuccess?: (data: T, action: 'create' | 'update' | 'delete') => void;
  onError?: (error: Error, action: 'create' | 'update' | 'delete') => void;
}

export function useCrudOperations<T = any, CreateInput = any, UpdateInput = any>({
  resourceName,
  endpoint,
  queryKey,
  transformData,
  onSuccess,
  onError,
}: CrudOptions<T>) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Fetch all items
  const {
    data: items = [],
    isLoading,
    error,
    refetch,
  } = useQuery<T[]>({
    queryKey,
    queryFn: async () => {
      const data = await apiRequest(endpoint);
      return transformData ? data.map(transformData) : data;
    },
  });

  // Create mutation
  const createMutation = useMutation({
    mutationFn: async (data: CreateInput) => {
      return apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify(data as any) as BodyInit,
      });
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey });
      toast({
        title: `${resourceName} created`,
        description: `${resourceName} has been created successfully.`,
      });
      onSuccess?.(data, 'create');
    },
    onError: (error: Error) => {
      toast({
        title: `Error creating ${resourceName}`,
        description: error.message,
        variant: "destructive",
      });
      onError?.(error, 'create');
    },
  });

  // Update mutation
  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: UpdateInput }) => {
      return apiRequest(`${endpoint}/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data as any) as BodyInit,
      });
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey });
      toast({
        title: `${resourceName} updated`,
        description: `${resourceName} has been updated successfully.`,
      });
      onSuccess?.(data, 'update');
    },
    onError: (error: Error) => {
      toast({
        title: `Error updating ${resourceName}`,
        description: error.message,
        variant: "destructive",
      });
      onError?.(error, 'update');
    },
  });

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest(`${endpoint}/${id}`, {
        method: 'DELETE',
      });
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey });
      toast({
        title: `${resourceName} deleted`,
        description: `${resourceName} has been deleted successfully.`,
      });
      onSuccess?.(data, 'delete');
    },
    onError: (error: Error) => {
      toast({
        title: `Error deleting ${resourceName}`,
        description: error.message,
        variant: "destructive",
      });
      onError?.(error, 'delete');
    },
  });

  return {
    items,
    isLoading,
    error,
    refetch,
    create: createMutation.mutate,
    update: updateMutation.mutate,
    delete: deleteMutation.mutate,
    isCreating: createMutation.isPending,
    isUpdating: updateMutation.isPending,
    isDeleting: deleteMutation.isPending,
  };
}