import useSWR from "swr";
import { showWorkflows } from "@api/workflow/definition/workflows";

const useWorkflows = () => {
  //Fetch the data using SWR
  // While a new version is rolling out to schools, check every few seconds so the list shows when it
  // finishes, or that it needs support.
  const { data, error, isValidating } = useSWR(
    showWorkflows.key(),
    () => showWorkflows.fetcher(),
    {
      refreshInterval: (latest) =>
        (latest || []).some(
          (w) =>
            w?.attributes?.rolloutStartedAt != null &&
            w?.attributes?.rolloutCompletedAt == null &&
            !w?.attributes?.needsSupport
        )
          ? 4000
          : 0,
    }
  );

  // console.log({ data });
  // console.log({ error });

  return {
    workflows: data,
    isLoading: !error && !data,
    isError: error,
    isValidating,
  };
};

export default useWorkflows;
