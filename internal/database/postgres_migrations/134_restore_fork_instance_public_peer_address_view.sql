-- Copyright (c) 2026, s0up and the autobrr contributors.
-- SPDX-License-Identifier: GPL-2.0-or-later

-- Keep fork ownership and client type alongside the upstream public_peer_address column.
-- Earlier view migrations may already have run before this upstream merge.
DROP VIEW IF EXISTS instances_view;
CREATE VIEW instances_view AS
SELECT i.id, i.client_type, i.owner_id,
       n.value AS name, h.value AS host, u.value AS username,
       i.password_encrypted, i.api_key_encrypted,
       bu.value AS basic_username, i.basic_password_encrypted,
       i.tls_skip_verify, i.sort_order, i.is_active,
       i.has_local_filesystem_access, i.use_hardlinks, i.hardlink_base_dir,
       i.hardlink_dir_preset, i.use_reflinks, i.fallback_to_regular_mode,
       i.ssh_host, i.ssh_port, i.ssh_username,
       i.ssh_key_encrypted, i.ssh_host_key_encrypted, i.ssh_tier, i.ssh_hardlink,
       i.public_peer_address
FROM instances i
LEFT JOIN string_pool n ON i.name_id = n.id
LEFT JOIN string_pool h ON i.host_id = h.id
LEFT JOIN string_pool u ON i.username_id = u.id
LEFT JOIN string_pool bu ON i.basic_username_id = bu.id;
