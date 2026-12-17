import wildflowerApi from "@api/base";
import { getCookie } from "cookies-next";

function getAuthHeader() {
  const token = getCookie("auth");
  return { headers: { Authorization: token } };
}

const workflowsApi = wildflowerApi.register("/v1/workflow", {});

export const showWorkflow = {
  key: (workflowId) => `/workflows/${workflowId}`,
  fetcher: (workflowId) => {
    const config = getAuthHeader();
    return workflowsApi
      .get(`/workflows/${workflowId}`, config)
      .then((response) => {
        return response;
      })
      .catch((error) => {
        wildflowerApi.handleErrors(error);
      });
  },
};

// The people a step of this checklist or journey can be given to: the school's current
// teacher leaders and emerging teacher leaders (server: workflow/assignable.ts).
export const showAssignablePeople = {
  key: (workflowId) => `/workflows/${workflowId}/assignable_people`,
  fetcher: (workflowId) => {
    const config = getAuthHeader();
    return workflowsApi
      .get(`/workflows/${workflowId}/assignable_people`, config)
      .then((response) => response)
      .catch((error) => {
        wildflowerApi.handleErrors(error);
      });
  },
};

export const showResources = {
  key: (workflowId, params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return `/workflows/${workflowId}/resources${
      queryString ? `?${queryString}` : ""
    }`;
  },
  fetcher: (workflowId, params = {}) => {
    const config = getAuthHeader();
    config.params = params;
    return workflowsApi
      .get(`/workflows/${workflowId}/resources`, config)
      .then((response) => {
        return response;
      })
      .catch((error) => {
        wildflowerApi.handleErrors(error);
      });
  },
};

async function update(workflowId, visible) {
  const config = getAuthHeader();
  try {
    const response = await workflowsApi.put(
      `/workflows/${workflowId}`,
      {
        workflow: {
          visible: visible,
        },
      },
      config
    );
    return response;
  } catch (error) {
    wildflowerApi.handleErrors(error);
  }
}
async function create(schoolId, definitionId) {
  const config = getAuthHeader();
  try {
    const response = await workflowsApi.post(
      `/workflows`,
      {
        workflow: {
          school_id: schoolId,
          definition_id: definitionId,
        },
      },
      config
    );
    return response;
  } catch (error) {
    wildflowerApi.handleErrors(error);
  }
}

export default {
  showWorkflow,
  showResources,
  update,
  create,
};
