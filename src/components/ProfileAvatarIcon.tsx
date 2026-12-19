import React from 'react';
import {
  Box,
  Compass,
  Layers,
  Server,
  Shield,
  Terminal,
} from 'lucide-react';
import { ProfileAvatarId } from '../lib/profile';

interface ProfileAvatarIconProps {
  avatarId: ProfileAvatarId;
  className?: string;
}

export const ProfileAvatarIcon: React.FC<ProfileAvatarIconProps> = ({
  avatarId,
  className = 'w-4 h-4',
}) => {
  switch (avatarId) {
    case 'cube':
      return <Box className={className} aria-hidden="true" />;
    case 'terminal':
      return <Terminal className={className} aria-hidden="true" />;
    case 'shield':
      return <Shield className={className} aria-hidden="true" />;
    case 'server':
      return <Server className={className} aria-hidden="true" />;
    case 'compass':
      return <Compass className={className} aria-hidden="true" />;
    case 'layers':
      return <Layers className={className} aria-hidden="true" />;
  }
};
