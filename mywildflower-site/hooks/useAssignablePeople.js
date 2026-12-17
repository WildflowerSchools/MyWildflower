import useSWR from "swr";
import { showAssignablePeople } from "@api/workflows";

// The school's current teacher leaders and emerging teacher leaders, who a step can be given to.
// Everyone who supports the school (ops guide, growth lead, staff, admins) and its own teacher
// leaders get the same list.
const useAssignablePeople = (workflowId) => {
  const { data, error } = useSWR(
    workflowId ? showAssignablePeople.key(workflowId) : null,
    () => showAssignablePeople.fetcher(workflowId),
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      dedupingInterval: 60000,
    }
  );

  return {
    people: data?.data?.data,
    isLoading: !error && !data,
    isError: error,
  };
};

export default useAssignablePeople;
