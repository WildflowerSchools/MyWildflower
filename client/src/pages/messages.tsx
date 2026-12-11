import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/useAuth";
import { useCurrentRole } from "@/hooks/useCurrentRole";
import AppLayout from "@/layouts/AppLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { Hash, Lock, Users, Plus, Send, Smile, Paperclip, MoreVertical, ArrowLeft, MessageCircle, Star, ChevronDown, ChevronRight, Inbox, MessageSquare, Mail, Search } from "lucide-react";
import type { Channel, Message } from "@shared/schema";

interface MessagesPageProps {}

export default function MessagesPage({}: MessagesPageProps) {
  const { user } = useAuth();
  const { currentRole } = useCurrentRole();
  const { t } = useTranslation();
  const [selectedChannel, setSelectedChannel] = useState<Channel | null>(null);
  const [messageContent, setMessageContent] = useState("");
  const [showNewChannelDialog, setShowNewChannelDialog] = useState(false);
  const [showChannelList, setShowChannelList] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    'unread-dms': true,
    'unread-mentions': true,
    'unread-starred': true,
    'unread-channels': true,
    'starred-channels': true,
    'all-dms': true,
    'all-channels': true,
  });
  const [starredChannels, setStarredChannels] = useState<Set<string>>(new Set());
  const [hoveredChannel, setHoveredChannel] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Get user roles to determine channel ordering
  const { data: userRoles = [] } = useQuery<any[]>({
    queryKey: ['/api/user/roles'],
    enabled: !!user,
  });

  // Fetch user channels
  const { data: channels = [] } = useQuery<Channel[]>({
    queryKey: ['/api/channels/my'],
    enabled: !!user,
  });

  // Fetch messages for selected channel
  const { data: messages = [] } = useQuery<Message[]>({
    queryKey: ['/api/channels', selectedChannel?.id, 'messages'],
    enabled: !!selectedChannel?.id,
  });

  // Send message mutation
  const sendMessageMutation = useMutation({
    mutationFn: async (data: { channelId: string; content: string }) => {
      return apiRequest('/api/messages', {
        method: 'POST',
        body: JSON.stringify(data),
        headers: { 'Content-Type': 'application/json' },
      } as any);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/channels', selectedChannel?.id, 'messages'] });
      setMessageContent("");
    },
    onError: (error) => {
      toast({
        title: "Error",
        description: "Failed to send message",
        variant: "destructive",
      });
    },
  });

  // Create channel mutation
  const createChannelMutation = useMutation({
    mutationFn: async (data: { name: string; type: string; schoolId?: string }) => {
      return apiRequest('/api/channels', {
        method: 'POST',
        body: JSON.stringify(data),
        headers: { 'Content-Type': 'application/json' },
      } as any);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/channels/my'] });
      setShowNewChannelDialog(false);
    },
    onError: (error) => {
      toast({
        title: "Error",
        description: "Failed to create channel",
        variant: "destructive",
      });
    },
  });

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Select first channel by default
  useEffect(() => {
    if (channels.length > 0 && !selectedChannel) {
      setSelectedChannel(channels[0]);
    }
  }, [channels, selectedChannel]);

  const handleSendMessage = () => {
    if (!messageContent.trim() || !selectedChannel) return;
    
    sendMessageMutation.mutate({
      channelId: selectedChannel.id,
      content: messageContent.trim(),
    });
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const getChannelIcon = (type: string) => {
    switch (type) {
      case 'public':
        return <Hash className="h-4 w-4" />;
      case 'private':
        return <Lock className="h-4 w-4" />;
      case 'dm':
        return <Users className="h-4 w-4" />;
      default:
        return <Hash className="h-4 w-4" />;
    }
  };

  const formatTime = (timestamp: string) => {
    const date = new Date(timestamp);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    if (diffDays === 0) {
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } else if (diffDays === 1) {
      return 'Yesterday ' + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } else {
      return date.toLocaleDateString() + ' ' + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
  };

  const getUserInitials = (message: any) => {
    if (message.senderName) {
      const names = message.senderName.split(' ');
      return names.length > 1 
        ? (names[0][0] + names[1][0]).toUpperCase()
        : names[0].substring(0, 2).toUpperCase();
    }
    return message.senderId.substring(0, 2).toUpperCase();
  };

  const getUserDisplayName = (message: any) => {
    return message.senderName || `User ${message.senderId.substring(0, 8)}`;
  };

  const toggleSection = (sectionName: string) => {
    setExpandedSections(prev => ({
      ...prev,
      [sectionName]: !prev[sectionName]
    }));
  };

  const toggleStar = (channelId: string) => {
    setStarredChannels(prev => {
      const newSet = new Set(prev);
      if (newSet.has(channelId)) {
        newSet.delete(channelId);
      } else {
        newSet.add(channelId);
      }
      return newSet;
    });
  };

  // Role-aware channel organization based on user's roles
  const organizeChannelsByRole = (channels: Channel[]) => {
    if (!userRoles || userRoles.length === 0) return { sections: [] };

    const isEducator = userRoles.some((role: any) => role.roleName?.startsWith('educator'));
    const isParent = userRoles.some((role: any) => role.roleName?.startsWith('parent'));
    const isBoard = userRoles.some((role: any) => role.roleName?.startsWith('board'));
    const isCentralPartner = userRoles.some((role: any) => role.roleName?.includes('central') || role.roleName?.includes('partner'));

    // Get user's schools from their roles
    const userSchoolIds = new Set(userRoles
      .filter((role: any) => role.schoolId)
      .map((role: any) => role.schoolId));

    // Mock unread counts and mentions (these would come from the API in real implementation)
    const getUnreadCount = (channel: Channel) => Math.floor(Math.random() * 5);
    const hasMentions = (channel: Channel) => Math.random() > 0.8;
    const hasUnread = (channel: Channel) => Math.random() > 0.6;

    // Filter channels based on search
    const filteredChannels = channels.filter( (channel: any) => 
      searchQuery === "" || 
      channel.name.toLowerCase().includes(searchQuery.toLowerCase())
    );

    // Categorize channels
    const dms = filteredChannels.filter( (c: any) => c.type === 'dm');
    const publicChannels = filteredChannels.filter( (c: any) => c.type === 'public');
    
    // Create organized sections
    const sections = [];

    // Helper function to organize DMs by role priority
    const organizeDMsByRole = (dms: Channel[]) => {
      const organizedDMs: any[] = [];
      
      if (isEducator) {
        // Fellow school-level educators first
        const educatorDMs = dms.filter( (dm: any) => {
          // In real implementation, this would check if the DM participant is an educator at user's school
          return dm.name.includes('educator') || dm.name.includes('teacher') || dm.name.includes('staff');
        });
        organizedDMs.push(...educatorDMs);
        
        // Family-specific channels alphabetically by family name
        // Group by family, with family channel first followed by each child channel
        const familyDMs = dms.filter( (dm: any) => {
          return dm.name.includes('family') || dm.name.includes('parent') || dm.name.includes('child');
        });
        
        // Group channels by family
        const familyGroups = new Map();
        familyDMs.forEach( (dm: any) => {
          // Extract family name from channel name (simplified logic)
          const familyMatch = dm.name.match(/(\w+)\s*family/i) || dm.name.match(/(\w+)\s*parent/i);
          const familyName = familyMatch ? familyMatch[1] : dm.name;
          
          if (!familyGroups.has(familyName)) {
            familyGroups.set(familyName, { family: null, children: [] });
          }
          
          if (dm.name.includes('family') || dm.name.includes('parent')) {
            familyGroups.get(familyName).family = dm;
          } else {
            familyGroups.get(familyName).children.push(dm);
          }
        });
        
        // Sort families alphabetically and add channels in order
        Array.from(familyGroups.keys()).sort().forEach(familyName => {
          const group = familyGroups.get(familyName);
          if (group.family) organizedDMs.push(group.family);
          group.children.sort((a: any, b: any) => a.name.localeCompare(b.name)).forEach((child: any) => {
            organizedDMs.push(child);
          });
        });
      }
      
      if (isParent) {
        // DMs with children's teachers and school staff
        const teacherDMs = dms.filter( (dm: any) => {
          return (dm.name.includes('teacher') || dm.name.includes('educator')) && 
                 !organizedDMs.includes(dm);
        });
        organizedDMs.push(...teacherDMs);
      }
      
      if (isBoard) {
        // Fellow board members grouped by school
        userSchoolIds.forEach(schoolId => {
          const boardDMs = dms.filter( (dm: any) => {
            return dm.name.includes('board') && 
                   dm.schoolId === schoolId && 
                   !organizedDMs.includes(dm);
          });
          organizedDMs.push(...boardDMs);
        });
      }
      
      // Everyone else
      const remainingDMs = dms.filter( (dm: any) => !organizedDMs.includes(dm));
      organizedDMs.push(...remainingDMs.sort((a, b) => a.name.localeCompare(b.name)));
      
      return organizedDMs;
    };

    // 1. Unread DMs first (organized by role priority)
    const unreadDMs = organizeDMsByRole(dms.filter((c: any) => hasUnread(c)));
    if (unreadDMs.length > 0) {
      sections.push({
        title: 'Unread Messages',
        key: 'unread-dms',
        channels: unreadDMs,
        icon: <MessageSquare className="h-4 w-4" />
      });
    }

    // 2. Channels with unread mentions
    const mentionChannels = publicChannels.filter((c: any) => hasMentions(c));
    if (mentionChannels.length > 0) {
      sections.push({
        title: 'Mentions & Reactions',
        key: 'unread-mentions',
        channels: mentionChannels,
        icon: <Inbox className="h-4 w-4" />
      });
    }

    // 3. Unread starred channels
    const unreadStarred = publicChannels.filter( (c: any) => starredChannels.has(c.id) && hasUnread(c));
    if (unreadStarred.length > 0) {
      sections.push({
        title: 'Starred (Unread)',
        key: 'unread-starred',
        channels: unreadStarred,
        icon: <Star className="h-4 w-4" />
      });
    }

    // 4. Other unread channels
    const otherUnread = publicChannels.filter( (c: any) => hasUnread(c) && !hasMentions(c) && !starredChannels.has(c.id));
    if (otherUnread.length > 0) {
      sections.push({
        title: 'Unread Channels',
        key: 'unread-channels',
        channels: otherUnread,
        icon: <Hash className="h-4 w-4" />
      });
    }

    // 5. All other starred channels
    const otherStarred = publicChannels.filter( (c: any) => starredChannels.has(c.id) && !hasUnread(c));
    if (otherStarred.length > 0) {
      sections.push({
        title: 'Starred',
        key: 'starred-channels',
        channels: otherStarred,
        icon: <Star className="h-4 w-4" />
      });
    }

    // 6. All other DMs (organized by role priority)
    const otherDMs = organizeDMsByRole(dms.filter( (c: any) => !hasUnread(c)));
    if (otherDMs.length > 0) {
      sections.push({
        title: 'Direct Messages',
        key: 'all-dms',
        channels: otherDMs,
        icon: <Users className="h-4 w-4" />
      });
    }

    // 7. All other channels organized by role-based priority
    const otherChannels = publicChannels.filter( (c: any) => 
      !hasUnread(c) && 
      !hasMentions(c) && 
      !starredChannels.has(c.id)
    );

    // Order channels by role priority
    const orderedChannels: any[] = [];

    if (isEducator) {
      // User's own school channels first
      userSchoolIds.forEach(schoolId => {
        const schoolChannels = otherChannels.filter( (c: any) => c.schoolId === schoolId);
        const general = schoolChannels.find( (c: any) => c.name.endsWith('-general'));
        const tlChannels = schoolChannels.filter( (c: any) => c.name.includes('-tl-') || c.name.includes('teacherleaders'));
        const staffChannels = schoolChannels.filter( (c: any) => 
          !c.name.endsWith('-general') && 
          !c.name.includes('-tl-') && 
          !c.name.includes('teacherleaders')
        );
        
        if (general) orderedChannels.push(general);
        orderedChannels.push(...tlChannels.sort((a, b) => a.name.localeCompare(b.name)));
        orderedChannels.push(...staffChannels.sort((a, b) => a.name.localeCompare(b.name)));
      });
    }

    if (isParent as any) {
      // Parent school channels
      userSchoolIds.forEach(schoolId => {
        const schoolChannels = otherChannels.filter( (c: any) => 
          c.schoolId === schoolId && 
          !orderedChannels.includes(c)
        );
        const general = schoolChannels.find( (c: any) => c.name.endsWith('-general'));
        const others = schoolChannels.filter( (c: any) => !c.name.endsWith('-general'));
        
        if (general && !orderedChannels.includes(general)) orderedChannels.push(general);
        orderedChannels.push(...others.filter( (c: any) => !orderedChannels.includes(c)).sort((a, b) => a.name.localeCompare(b.name)));
      });
    }

    if (isBoard) {
      // Board school channels
      userSchoolIds.forEach(schoolId => {
        const schoolChannels = otherChannels.filter( (c: any) => 
          c.schoolId === schoolId && 
          !orderedChannels.includes(c)
        );
        const general = schoolChannels.find( (c: any) => c.name.endsWith('-general'));
        const boardChannels = schoolChannels.filter( (c: any) => c.name.includes('board'));
        const others = schoolChannels.filter( (c: any) => !c.name.endsWith('-general') && !c.name.includes('board'));
        
        if (general && !orderedChannels.includes(general)) orderedChannels.push(general);
        orderedChannels.push(...boardChannels.filter(c => !orderedChannels.includes(c)));
        orderedChannels.push(...others.filter( (c: any) => !orderedChannels.includes(c)).sort((a, b) => a.name.localeCompare(b.name)));
      });
    }

    // Network-wide channels
    const networkChannels = otherChannels.filter( (c: any) => 
      !c.schoolId && 
      !orderedChannels.includes(c) &&
      !c.name.startsWith('foundation-')
    );
    const networkGeneral = networkChannels.find( (c: any) => c.name === 'general');
    const networkOthers = networkChannels.filter( (c: any) => c.name !== 'general');
    
    if (networkGeneral) orderedChannels.push(networkGeneral);
    orderedChannels.push(...networkOthers.sort((a, b) => a.name.localeCompare(b.name)));

    // Foundation channels
    const foundationChannels = otherChannels.filter( (c: any) => 
      c.name.startsWith('foundation-') && 
      !orderedChannels.includes(c)
    );
    const foundationGeneral = foundationChannels.find( (c: any) => c.name === 'foundation-general');
    const foundationOthers = foundationChannels.filter( (c: any) => c.name !== 'foundation-general');
    
    if (foundationGeneral) orderedChannels.push(foundationGeneral);
    orderedChannels.push(...foundationOthers.sort((a, b) => a.name.localeCompare(b.name)));

    // Central partner sees all remaining school channels
    if (isCentralPartner) {
      const remainingChannels = otherChannels.filter( (c: any) => !orderedChannels.includes(c));
      orderedChannels.push(...remainingChannels.sort((a, b) => a.name.localeCompare(b.name)));
    }

    if (orderedChannels.length > 0) {
      sections.push({
        title: 'Channels',
        key: 'all-channels',
        channels: orderedChannels,
        icon: <Hash className="h-4 w-4" />
      });
    }

    return { sections };
  };

  if (!user) {
    return <div>Loading...</div>;
  }

  return (
    <AppLayout user={user} currentRole={currentRole} disableRoleSelector={true} fullBleed={true}>
      <div className="flex h-full bg-white dark:bg-gray-900 overflow-hidden">
        {/* Channel List - Mobile: Full screen, Desktop: Sidebar */}
        <div className={`${
          showChannelList ? 'flex' : 'hidden'
        } lg:flex w-full lg:w-64 bg-gray-50 dark:bg-gray-800 border-r border-gray-200 dark:border-gray-700 flex-col h-full`}>
          
          {/* Header with Search */}
          <div className="p-3 border-b border-gray-200 dark:border-gray-700 space-y-3">
            <div className="flex items-center justify-between">
              <h1 className="text-lg font-semibold text-gray-900 dark:text-white">Wildflower Network</h1>
              <Button size="sm" variant="ghost" className="h-6 w-6 p-0">
                <Plus className="h-4 w-4" />
              </Button>
            </div>
            
            {/* Search Bar */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search conversations..."
                className="pl-9 h-8 bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600"
              />
            </div>
          </div>

          {/* Channels List */}
          <ScrollArea className="flex-1">
            <div className="p-2 space-y-2">
              {(() => {
                const { sections } = organizeChannelsByRole(channels);
                
                const renderChannel = (channel: Channel, showUnreadBadge = false) => (
                  <div
                    key={channel.id}
                    onClick={() => {
                      setSelectedChannel(channel);
                      setShowChannelList(false);
                    }}
                    onMouseEnter={() => setHoveredChannel(channel.id)}
                    onMouseLeave={() => setHoveredChannel(null)}
                    className={`flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors group ${
                      selectedChannel?.id === channel.id
                        ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-200'
                        : 'hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300'
                    }`}
                  >
                    {getChannelIcon(channel.type)}
                    <span className={`text-sm truncate flex-1 ${
                      showUnreadBadge ? 'font-semibold' : 'font-normal'
                    }`}>
                      {channel.name}
                    </span>
                    
                    <div className="flex items-center gap-1">
                      {/* Unread badge */}
                      {showUnreadBadge && (
                        <Badge variant="destructive" className="h-4 w-4 p-0 text-xs rounded-full flex items-center justify-center">
                          {Math.floor(Math.random() * 9) + 1}
                        </Badge>
                      )}
                      
                      {/* Star button */}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleStar(channel.id);
                        }}
                        className={`p-1 rounded transition-opacity ${
                          starredChannels.has(channel.id) 
                            ? 'opacity-100' 
                            : hoveredChannel === channel.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        <Star
                          className={`h-3 w-3 ${
                            starredChannels.has(channel.id)
                              ? 'fill-yellow-400 text-yellow-400'
                              : 'text-gray-400 hover:text-yellow-400'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                );

                const renderSection = (section: any) => (
                  <div key={section.key} className="space-y-1">
                    <div 
                      className="flex items-center justify-between px-2 py-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded cursor-pointer group"
                      onClick={() => toggleSection(section.key)}
                    >
                      <div className="flex items-center gap-2">
                        {section.icon}
                        <span className="text-xs font-medium text-gray-600 dark:text-gray-400 uppercase tracking-wide">
                          {section.title}
                        </span>
                        {section.channels.length > 0 && (
                          <Badge variant="secondary" className="h-4 text-xs px-1">
                            {section.channels.length}
                          </Badge>
                        )}
                      </div>
                      {expandedSections[section.key] ? 
                        <ChevronDown className="h-3 w-3 text-gray-400" /> : 
                        <ChevronRight className="h-3 w-3 text-gray-400" />
                      }
                    </div>
                    
                    {expandedSections[section.key] && (
                      <div className="space-y-0.5 pl-1">
                        {section.channels.map((channel: Channel) => 
                          renderChannel(channel, section.key.includes('unread'))
                        )}
                      </div>
                    )}
                  </div>
                );

                return (
                  <>
                    {sections.map(renderSection)}
                    
                    {sections.length === 0 && (
                      <div className="text-center py-8">
                        <MessageCircle className="h-8 w-8 mx-auto text-gray-400 mb-2" />
                        <p className="text-sm text-gray-500 dark:text-gray-400">
                          {searchQuery ? 'No conversations found' : 'No conversations yet'}
                        </p>
                      </div>
                    )}
                  </>
                );
              })()}
              
              {channels.length === 0 && (
                <div className="text-center py-8">
                  <MessageCircle className="h-12 w-12 mx-auto mb-4 text-gray-300 dark:text-gray-600" />
                  <p className="text-gray-600 dark:text-gray-400">No channels yet</p>
                  <p className="text-sm text-gray-500 dark:text-gray-500">Create a channel to start messaging</p>
                </div>
              )}
            </div>
          </ScrollArea>
        </div>

        {/* Main Chat Area */}
        {selectedChannel ? (
          <div className={`${
            showChannelList ? 'hidden' : 'flex'
          } lg:flex flex-1 flex-col w-full h-full overflow-hidden`}>
            {/* Chat Header */}
            <div className="p-4 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  {/* Back button for mobile */}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="lg:hidden"
                    onClick={() => setShowChannelList(true)}
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </Button>
                  {getChannelIcon(selectedChannel.type)}
                  <div>
                    <h2 className="font-semibold text-lg lg:text-base text-gray-900 dark:text-white">
                      {selectedChannel.name || `${selectedChannel.type} channel`}
                    </h2>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      {selectedChannel.type === 'public' ? 'Public channel' : 
                       selectedChannel.type === 'private' ? 'Private channel' : 'Direct message'}
                    </p>
                  </div>
                </div>
                <Button variant="ghost" size="sm">
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Messages Area */}
            <ScrollArea className="flex-1 p-4">
              <div className="space-y-4">
                {messages.length === 0 ? (
                  <div className="text-center py-8 text-gray-500 dark:text-gray-400">
                    <Hash className="h-12 w-12 mx-auto mb-4 text-gray-300 dark:text-gray-600" />
                    <p className="text-lg font-medium">No messages yet</p>
                    <p>Start the conversation by sending a message!</p>
                  </div>
                ) : (
                  messages.map((message) => (
                    <div key={message.id} className="flex gap-3">
                      <Avatar className="h-8 w-8 mt-1">
                        <AvatarFallback className="text-xs">
                          {getUserInitials(message)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-medium text-gray-900 dark:text-white">
                            {getUserDisplayName(message)}
                          </span>
                          <span className="text-xs text-gray-500 dark:text-gray-400">
                            {formatTime(String(message.sentAt || message.createdAt || ''))}
                          </span>
                          {message.isUrgent && (
                            <Badge variant="destructive" className="text-xs">
                              Urgent
                            </Badge>
                          )}
                          {message.isPinned && (
                            <Badge variant="secondary" className="text-xs">
                              Pinned
                            </Badge>
                          )}
                        </div>
                        <div className="text-gray-800 dark:text-gray-200 whitespace-pre-wrap">
                          {message.content}
                        </div>
                      </div>
                    </div>
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>
            </ScrollArea>

            {/* Message Input */}
            <div className="p-3 lg:p-4 border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900">
              <div className="flex gap-3 items-end">
                <div className="flex-1 relative">
                  <Textarea
                    value={messageContent}
                    onChange={(e) => setMessageContent(e.target.value)}
                    onKeyPress={handleKeyPress}
                    placeholder={`Message ${selectedChannel.name || 'this channel'}...`}
                    className="min-h-[48px] lg:min-h-[44px] max-h-32 resize-none pr-16 lg:pr-20 dark:bg-gray-800 dark:border-gray-600 text-base lg:text-sm rounded-xl"
                    rows={1}
                  />
                  <div className="absolute right-2 bottom-2 flex gap-1">
                    <Button variant="ghost" size="sm" className="h-7 w-7 lg:h-6 lg:w-6 p-0">
                      <Smile className="h-5 w-5 lg:h-4 lg:w-4" />
                    </Button>
                    <Button variant="ghost" size="sm" className="h-7 w-7 lg:h-6 lg:w-6 p-0">
                      <Paperclip className="h-5 w-5 lg:h-4 lg:w-4" />
                    </Button>
                  </div>
                </div>
                <Button
                  onClick={handleSendMessage}
                  disabled={!messageContent.trim() || sendMessageMutation.isPending}
                  className="h-12 w-12 lg:h-10 lg:w-10 p-0 rounded-full"
                  size="sm"
                >
                  <Send className="h-5 w-5 lg:h-4 lg:w-4" />
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className={`${
            showChannelList ? 'hidden' : 'flex'
          } lg:flex flex-1 items-center justify-center bg-gray-50 dark:bg-gray-800`}>
            <div className="text-center px-4">
              <MessageCircle className="h-16 w-16 mx-auto text-gray-300 dark:text-gray-600" />
              <Button 
                onClick={() => setShowChannelList(true)}
                className="lg:hidden mt-4"
                variant="outline"
              >
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back to channels
              </Button>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}