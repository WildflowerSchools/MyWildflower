import { Snackbar, Alert } from "@mui/material";

/** Tells an admin that a change in the workflow editor did not save, and why. Stays until closed. */
const SaveErrorSnackbar = ({ message, onClose }) => (
  <Snackbar
    open={!!message}
    onClose={(_event, reason) => reason !== "clickaway" && onClose()}
    anchorOrigin={{ vertical: "top", horizontal: "center" }}
  >
    <Alert severity="error" onClose={onClose} sx={{ width: "100%" }}>
      {message}
    </Alert>
  </Snackbar>
);

export default SaveErrorSnackbar;
