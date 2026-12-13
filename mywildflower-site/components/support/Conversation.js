import { Stack, Box } from "@mui/material";
import { Typography } from "@ui";
import { when } from "@lib/support";

// A request's opening message and its replies, oldest first. Internal notes (the team only) are shaded.
export default function Conversation({ request }) {
  const first = {
    id: "first",
    author: { name: request.requester.name, email: request.requester.email },
    fromTeam: false,
    internal: false,
    body: request.body,
    createdAt: request.createdAt,
  };
  return (
    <Stack spacing={2}>
      {[first, ...request.messages].map((m) => (
        <Box
          key={m.id}
          sx={{
            p: 3,
            borderRadius: 2,
            border: "1px solid #EAEAEA",
            background: m.internal ? "#FEF8DF" : m.fromTeam ? "#E0F4F3" : "#FFFFFF",
            ml: m.fromTeam ? { sm: 6 } : 0,
            mr: m.fromTeam ? 0 : { sm: 6 },
          }}
        >
          <Stack direction="row" justifyContent="space-between" spacing={2} mb={1}>
            <Typography variant="bodySmall" bold>
              {m.author.name || m.author.email}
              {m.fromTeam ? " · Wildflower" : ""}
              {m.internal ? " · internal note" : ""}
            </Typography>
            <Typography variant="bodySmall" lightened>
              {when(m.createdAt)}
            </Typography>
          </Stack>
          <Typography variant="bodyRegular" sx={{ whiteSpace: "pre-wrap" }}>
            {m.body}
          </Typography>
        </Box>
      ))}
    </Stack>
  );
}
